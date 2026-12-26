import io
import os
import uuid

from pymongo import MongoClient

from app.core.config import settings
from tests.conftest import TEST_DB_NAME
from tests.test_analysis import _fake_jpeg_bytes

_db = MongoClient(os.environ.get("MONGO_URI", "mongodb://localhost:27017"))[TEST_DB_NAME]

PASSWORD = "deletepass123"


def _register_patient(client):
    suffix = uuid.uuid4().hex[:8]
    res = client.post(
        "/api/auth/register-patient",
        json={
            "phone": f"6{int(suffix, 16) % 10**9:09d}",
            "email": f"delete.{suffix}@example.com",
            "password": PASSWORD,
            "full_name": "Delete Me",
            "age": 31,
            "skin_type": "oily",
        },
    )
    assert res.status_code in (200, 201), res.text
    headers = {"Authorization": f"Bearer {res.json()['access_token']}"}
    me = client.get("/api/auth/me", headers=headers).json()
    return headers, me


def _give_patient_data(client, headers, me):
    """A scan (session + photo files + treatment plans), a message, an avatar,
    and a doctor's notification pointing at this patient's chart."""
    pid = me["patient_id"]
    files = {
        "file": ("front.jpg", io.BytesIO(_fake_jpeg_bytes()), "image/jpeg"),
        "file_left": ("left.jpg", io.BytesIO(_fake_jpeg_bytes()), "image/jpeg"),
    }
    res = client.post("/api/analysis/analyze", files=files, data={"patient_id": pid, "scan_types": "acne"}, headers=headers)
    assert res.status_code == 200, res.text
    res = client.post(f"/api/patients/{pid}/messages", json={"body": "Hello doctor"}, headers=headers)
    assert res.status_code in (200, 201), res.text
    res = client.post(
        "/api/auth/me/avatar", files={"file": ("me.jpg", io.BytesIO(_fake_jpeg_bytes()), "image/jpeg")}, headers=headers
    )
    assert res.status_code == 200, res.text
    _db.notifications.insert_one(
        {"_id": f"doc-notif-{pid}", "user_id": -1, "type": "new_message", "link": f"/progress/{pid}", "is_read": False}
    )


def _photo_files(pid, user_id):
    names = set()
    for s in _db.sessions.find({"patient_id": pid}):
        names.add(s["image_path"])
        names.update((s.get("image_paths") or {}).values())
    user = _db.users.find_one({"_id": user_id}) or {}
    if user.get("avatar_filename"):
        names.add(user["avatar_filename"])
    return {os.path.join(settings.UPLOAD_DIR, n) for n in names}


def test_patient_deletes_account_and_all_data(client):
    headers, me = _register_patient(client)
    _give_patient_data(client, headers, me)
    pid, uid = me["patient_id"], me["id"]

    files = _photo_files(pid, uid)
    assert len(files) == 3 and all(os.path.exists(f) for f in files)  # front, left, avatar
    assert _db.treatment_plans.count_documents({"patient_id": pid}) > 0
    assert _db.messages.count_documents({"patient_id": pid}) == 1

    res = client.post("/api/auth/me/delete", json={"password": PASSWORD}, headers=headers)
    assert res.status_code == 204, res.text

    assert _db.users.find_one({"_id": uid}) is None
    assert _db.patients.find_one({"_id": pid}) is None
    for coll in ("sessions", "treatment_plans", "messages", "appointments"):
        assert _db[coll].count_documents({"patient_id": pid}) == 0, coll
    assert _db.notifications.count_documents({"user_id": uid}) == 0
    assert _db.notifications.count_documents({"link": f"/progress/{pid}"}) == 0
    assert not any(os.path.exists(f) for f in files)

    # The old token no longer works, and the account can't log in again.
    assert client.get("/api/auth/me", headers=headers).status_code == 401
    res = client.post("/api/auth/login", data={"username": me["phone"], "password": PASSWORD})
    assert res.status_code == 401


def test_wrong_password_deletes_nothing(client):
    headers, me = _register_patient(client)
    _give_patient_data(client, headers, me)

    res = client.post("/api/auth/me/delete", json={"password": "not-my-password"}, headers=headers)
    assert res.status_code == 403
    assert res.json()["detail"] == "Incorrect password"
    assert _db.users.find_one({"_id": me["id"]}) is not None
    assert _db.sessions.count_documents({"patient_id": me["patient_id"]}) == 1


def test_deleting_one_patient_leaves_others_untouched(client):
    headers_a, me_a = _register_patient(client)
    headers_b, me_b = _register_patient(client)
    _give_patient_data(client, headers_b, me_b)

    assert client.post("/api/auth/me/delete", json={"password": PASSWORD}, headers=headers_a).status_code == 204

    assert _db.users.find_one({"_id": me_b["id"]}) is not None
    assert _db.sessions.count_documents({"patient_id": me_b["patient_id"]}) == 1
    assert _db.messages.count_documents({"patient_id": me_b["patient_id"]}) == 1
    assert all(os.path.exists(f) for f in _photo_files(me_b["patient_id"], me_b["id"]))


def test_staff_accounts_cannot_self_delete(client, auth_headers):
    res = client.post("/api/auth/me/delete", json={"password": "whatever"}, headers=auth_headers)
    assert res.status_code == 403
    assert "administrator" in res.json()["detail"]
