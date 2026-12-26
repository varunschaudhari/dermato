from datetime import datetime

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile, status
from fastapi.security import OAuth2PasswordRequestForm

from app.core.config import settings
from app.core.limiter import limiter
from app.core.security import (
    create_access_token,
    create_password_reset_token,
    get_current_user,
    hash_password,
    require_role,
    verify_password,
    verify_password_reset_token,
)
from app.db.database import get_db, next_id, to_ns
from app.schemas import (
    AccountDeleteRequest,
    PasswordChange,
    PasswordResetConfirm,
    PasswordResetRequest,
    PatientSelfRegister,
    PushTokenUpdate,
    Token,
    UserCreate,
    UserOut,
    UserUpdate,
    WorkingHoursUpdate,
)
from app.services.mailer import send_password_reset_email
from app.services.account_deletion import delete_patient_account
from app.services.uploads import save_upload, validate_image

router = APIRouter()

# Roles creatable via POST /users (this endpoint is for staff accounts only —
# patient login accounts are created via POST /api/patients/{patient_id}/account
# so they can be linked to an existing patient record).
STAFF_ROLES = {"admin", "dermatologist"}


@router.post("/register", response_model=UserOut)
@limiter.limit(settings.LOGIN_RATE_LIMIT)
def register(request: Request, payload: UserCreate, db=Depends(get_db)):
    if db.users.find_one({"phone": payload.phone}):
        raise HTTPException(status_code=400, detail="Phone number already registered")
    if db.users.find_one({"email": payload.email}):
        raise HTTPException(status_code=400, detail="Email already registered")

    # Public self-registration is always a dermatologist account; admin accounts
    # are created by an existing admin via POST /users.
    doc = {
        "_id": next_id("users"),
        "phone": payload.phone,
        "email": payload.email,
        "hashed_password": hash_password(payload.password),
        "full_name": payload.full_name,
        "role": "dermatologist",
        "is_active": True,
        "created_at": datetime.utcnow(),
        "patient_id": None,
    }
    db.users.insert_one(doc)
    return to_ns(doc)


@router.post("/register-patient", response_model=Token)
@limiter.limit(settings.LOGIN_RATE_LIMIT)
def register_patient(request: Request, payload: PatientSelfRegister, db=Depends(get_db)):
    """Public patient self-registration — creates the patient record and its
    login account together and signs them in immediately (no email verification
    step, matching the same instant-signup behavior as /register)."""
    if db.users.find_one({"phone": payload.phone}):
        raise HTTPException(status_code=400, detail="Phone number already registered")
    if db.users.find_one({"email": payload.email}):
        raise HTTPException(status_code=400, detail="Email already registered")
    if len(payload.password) < 8:
        raise HTTPException(status_code=400, detail="Password must be at least 8 characters")

    patient_doc = {
        "_id": next_id("patients"),
        "name": payload.full_name,
        "age": payload.age,
        "skin_type": payload.skin_type,
        "created_at": datetime.utcnow(),
        # Self-registered patients start unclaimed, same as ones created by an
        # admin — any dermatologist can pick them up from the patient list.
        "assigned_doctor_id": None,
    }
    db.patients.insert_one(patient_doc)

    user_doc = {
        "_id": next_id("users"),
        "phone": payload.phone,
        "email": payload.email,
        "hashed_password": hash_password(payload.password),
        "full_name": payload.full_name,
        "role": "patient",
        "is_active": True,
        "created_at": datetime.utcnow(),
        "patient_id": patient_doc["_id"],
    }
    db.users.insert_one(user_doc)

    token = create_access_token(subject=user_doc["email"])
    return Token(access_token=token)


@router.post("/login", response_model=Token)
@limiter.limit(settings.LOGIN_RATE_LIMIT)
def login(request: Request, form_data: OAuth2PasswordRequestForm = Depends(), db=Depends(get_db)):
    # form_data.username carries whatever identifier the patient typed -- phone
    # number or email, either is accepted. OAuth2PasswordRequestForm's field is
    # always named "username" regardless of which one it holds.
    user = to_ns(db.users.find_one(
        {"$or": [{"phone": form_data.username}, {"email": form_data.username}]}
    ))
    if not user or not verify_password(form_data.password, user.hashed_password) or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect phone number, email, or password",
            headers={"WWW-Authenticate": "Bearer"},
        )
    token = create_access_token(subject=user.email)
    return Token(access_token=token)


@router.get("/me", response_model=UserOut)
def me(current_user=Depends(get_current_user)):
    return current_user


@router.patch("/me", response_model=UserOut)
def update_me(payload: UserUpdate, db=Depends(get_db), current_user=Depends(get_current_user)):
    updates = {}
    if payload.phone and payload.phone != getattr(current_user, "phone", None):
        if db.users.find_one({"phone": payload.phone}):
            raise HTTPException(status_code=400, detail="Phone number already registered")
        updates["phone"] = payload.phone
    if payload.email and payload.email != current_user.email:
        if db.users.find_one({"email": payload.email}):
            raise HTTPException(status_code=400, detail="Email already registered")
        updates["email"] = payload.email
    if payload.full_name is not None:
        updates["full_name"] = payload.full_name
    if payload.bio is not None:
        updates["bio"] = payload.bio
    if payload.specialization is not None:
        updates["specialization"] = payload.specialization
    if payload.credentials is not None:
        updates["credentials"] = payload.credentials

    if updates:
        db.users.update_one({"_id": current_user.id}, {"$set": updates})

    return to_ns(db.users.find_one({"_id": current_user.id}))


@router.post("/me/avatar", response_model=UserOut)
async def upload_avatar(file: UploadFile = File(...), db=Depends(get_db), current_user=Depends(get_current_user)):
    contents = await validate_image(file)
    filename = save_upload(contents, file.filename)
    db.users.update_one({"_id": current_user.id}, {"$set": {"avatar_filename": filename}})
    return to_ns(db.users.find_one({"_id": current_user.id}))


_WEEKDAYS = {"mon", "tue", "wed", "thu", "fri", "sat", "sun"}


@router.patch("/me/working-hours", response_model=UserOut)
def update_working_hours(payload: WorkingHoursUpdate, db=Depends(get_db), current_user=Depends(get_current_user)):
    """Dermatologist-only -- these hours drive the patient-facing available-
    slots picker (GET /appointments/doctors/{id}/available-slots)."""
    if current_user.role != "dermatologist":
        raise HTTPException(status_code=403, detail="Only dermatologists can set working hours")

    for day, window in payload.working_hours.items():
        if day not in _WEEKDAYS:
            raise HTTPException(status_code=400, detail=f"Unknown day '{day}', expected one of {sorted(_WEEKDAYS)}")
        try:
            datetime.strptime(window["start"], "%H:%M")
            datetime.strptime(window["end"], "%H:%M")
        except (KeyError, ValueError):
            raise HTTPException(status_code=400, detail=f"Invalid time window for '{day}', expected HH:MM")

    db.users.update_one({"_id": current_user.id}, {"$set": {"working_hours": payload.working_hours}})
    return to_ns(db.users.find_one({"_id": current_user.id}))


@router.post("/me/consent", response_model=UserOut)
def give_consent(db=Depends(get_db), current_user=Depends(get_current_user)):
    """Records acceptance of the AI-assisted-screening disclaimer. One-time per
    account — the frontend gates self-service analysis behind this."""
    db.users.update_one({"_id": current_user.id}, {"$set": {"consent_given_at": datetime.utcnow()}})
    return to_ns(db.users.find_one({"_id": current_user.id}))


@router.post("/me/delete", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit(settings.LOGIN_RATE_LIMIT)
def delete_my_account(
    request: Request, payload: AccountDeleteRequest, db=Depends(get_db), current_user=Depends(get_current_user)
):
    """Permanently erases the signed-in patient's account and all their data
    (see services/account_deletion.py). Required by Google Play for apps with
    in-app sign-up. POST rather than DELETE so the password confirmation
    travels in an ordinary JSON body. Rate-limited like login, since it checks
    a password."""
    if current_user.role != "patient":
        raise HTTPException(
            status_code=403, detail="Staff accounts can't be deleted here. Ask an administrator to remove the account."
        )
    user_doc = db.users.find_one({"_id": current_user.id})
    # 403, not 401: a wrong password here mustn't look like an expired login.
    if not user_doc or not verify_password(payload.password, user_doc["hashed_password"]):
        raise HTTPException(status_code=403, detail="Incorrect password")
    delete_patient_account(db, to_ns(user_doc))


@router.post("/me/push-token")
def register_push_token(payload: PushTokenUpdate, db=Depends(get_db), current_user=Depends(get_current_user)):
    """Stores this device's FCM registration token so notify_user (notifier.py)
    can push to it. Self-service only -- the mobile app calls this right after
    login/registration (see AuthContext.loginWithToken on the mobile side)."""
    db.users.update_one({"_id": current_user.id}, {"$set": {"push_token": payload.token}})
    return {"detail": "Push token registered"}


@router.delete("/me/push-token")
def clear_push_token(db=Depends(get_db), current_user=Depends(get_current_user)):
    """Called on logout so a shared/reset device doesn't keep receiving the
    previous user's pushes."""
    db.users.update_one({"_id": current_user.id}, {"$set": {"push_token": None}})
    return {"detail": "Push token cleared"}


@router.post("/me/password")
def change_password(payload: PasswordChange, db=Depends(get_db), current_user=Depends(get_current_user)):
    if not verify_password(payload.current_password, current_user.hashed_password):
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    if len(payload.new_password) < 8:
        raise HTTPException(status_code=400, detail="New password must be at least 8 characters")

    db.users.update_one(
        {"_id": current_user.id}, {"$set": {"hashed_password": hash_password(payload.new_password)}}
    )
    return {"detail": "Password updated"}


@router.post("/forgot-password")
@limiter.limit(settings.LOGIN_RATE_LIMIT)
def forgot_password(request: Request, payload: PasswordResetRequest, db=Depends(get_db)):
    user = to_ns(db.users.find_one({"email": payload.email}))
    if user and user.is_active:
        token = create_password_reset_token(user)
        reset_link = f"{settings.FRONTEND_URL}/reset-password?token={token}"
        send_password_reset_email(user.email, reset_link)

    # Same response whether or not the email is registered, so this endpoint
    # can't be used to enumerate which emails have accounts.
    return {"detail": "If that email is registered, a reset link has been sent."}


@router.post("/reset-password")
@limiter.limit(settings.LOGIN_RATE_LIMIT)
def reset_password(request: Request, payload: PasswordResetConfirm, db=Depends(get_db)):
    user = verify_password_reset_token(payload.token, db)
    if not user:
        raise HTTPException(status_code=400, detail="Invalid or expired reset link")
    if len(payload.new_password) < 8:
        raise HTTPException(status_code=400, detail="Password must be at least 8 characters")

    db.users.update_one({"_id": user.id}, {"$set": {"hashed_password": hash_password(payload.new_password)}})
    return {"detail": "Password reset successful"}


@router.get("/users", response_model=list[UserOut])
def list_users(db=Depends(get_db), _=Depends(require_role("admin"))):
    return [to_ns(d) for d in db.users.find()]


@router.post("/users", response_model=UserOut)
def create_user(payload: UserCreate, db=Depends(get_db), _=Depends(require_role("admin"))):
    if payload.role not in STAFF_ROLES:
        raise HTTPException(status_code=400, detail=f"role must be one of {sorted(STAFF_ROLES)}")
    if db.users.find_one({"phone": payload.phone}):
        raise HTTPException(status_code=400, detail="Phone number already registered")
    if db.users.find_one({"email": payload.email}):
        raise HTTPException(status_code=400, detail="Email already registered")

    doc = {
        "_id": next_id("users"),
        "phone": payload.phone,
        "email": payload.email,
        "hashed_password": hash_password(payload.password),
        "full_name": payload.full_name,
        "role": payload.role,
        "is_active": True,
        "created_at": datetime.utcnow(),
        "patient_id": None,
    }
    db.users.insert_one(doc)
    return to_ns(doc)


@router.patch("/users/{user_id}/deactivate", response_model=UserOut)
def deactivate_user(user_id: int, db=Depends(get_db), admin=Depends(require_role("admin"))):
    if user_id == admin.id:
        raise HTTPException(status_code=400, detail="Cannot deactivate your own account")

    if not db.users.find_one({"_id": user_id}):
        raise HTTPException(status_code=404, detail="User not found")

    db.users.update_one({"_id": user_id}, {"$set": {"is_active": False}})
    return to_ns(db.users.find_one({"_id": user_id}))
