"""
Self-service account deletion for patients (POST /api/auth/me/delete).

Google Play requires apps that let people create an account to also let them
delete it, together with its data. ClearSkin AI's policy is to erase everything,
immediately and permanently -- keep DermatoMobile's/the web Profile wording,
frontend/public/delete-account.html and the privacy policy in step with this.

Every collection that holds a patient's data is listed here, so that adding a
new one means adding it to this function (and to tests/test_account_deletion.py).
"""
import os

from app.core.config import settings


def _remove_uploads(filenames: set[str]) -> int:
    removed = 0
    for name in filenames:
        # basename(): stored names are bare uuid filenames, but never let a
        # malformed value point outside the upload directory.
        path = os.path.join(settings.UPLOAD_DIR, os.path.basename(name))
        try:
            os.remove(path)
            removed += 1
        except FileNotFoundError:
            pass
        except OSError as exc:  # the record is gone either way; don't fail the request
            print(f"Account deletion: could not remove {path}: {exc}")
    return removed


def delete_patient_account(db, user) -> dict:
    """Erases a patient's login, profile, scans (and their photo files),
    treatment plans and their check-ins, messages, appointments and
    notifications -- including doctors' notifications that point at this
    patient's chart. Returns how many records of each kind were removed."""
    counts: dict[str, int] = {}
    files: set[str] = set()
    patient_id = getattr(user, "patient_id", None)

    if patient_id is not None:
        for s in db.sessions.find({"patient_id": patient_id}, {"image_path": 1, "image_paths": 1}):
            if s.get("image_path"):
                files.add(s["image_path"])
            files.update(p for p in (s.get("image_paths") or {}).values() if p)

        plan_ids = [p["_id"] for p in db.treatment_plans.find({"patient_id": patient_id}, {"_id": 1})]
        counts["routine_checkins"] = db.routine_checkins.delete_many({"plan_id": {"$in": plan_ids}}).deleted_count
        counts["treatment_plans"] = db.treatment_plans.delete_many({"patient_id": patient_id}).deleted_count
        counts["sessions"] = db.sessions.delete_many({"patient_id": patient_id}).deleted_count
        counts["messages"] = db.messages.delete_many({"patient_id": patient_id}).deleted_count
        counts["appointments"] = db.appointments.delete_many({"patient_id": patient_id}).deleted_count
        # Doctors' "new message" / "severity worsened" notifications link to
        # this patient's chart, which is about to stop existing.
        counts["doctor_notifications"] = db.notifications.delete_many({"link": f"/progress/{patient_id}"}).deleted_count
        counts["patients"] = db.patients.delete_one({"_id": patient_id}).deleted_count

    if getattr(user, "avatar_filename", None):
        files.add(user.avatar_filename)
    counts["notifications"] = db.notifications.delete_many({"user_id": user.id}).deleted_count
    counts["users"] = db.users.delete_one({"_id": user.id}).deleted_count

    # Database first: once the records are gone nothing serves these files,
    # so a failure to remove one can't leave the account half-deleted.
    counts["files"] = _remove_uploads(files)
    return counts
