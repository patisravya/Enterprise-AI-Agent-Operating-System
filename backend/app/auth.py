import hashlib
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional, Tuple
import bcrypt
import jwt
from fastapi import Depends, Header, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.models import Organization, OrganizationMember, RefreshToken, Role, User

settings = get_settings()
security = HTTPBearer(auto_error=False)

ROLE_PERMISSIONS = {
    "Organization Owner": {"*"},
    "Administrator": {
        "agents:read", "agents:write", "agents:execute",
        "context:read", "context:write",
        "workflows:read", "workflows:write", "workflows:execute",
        "tools:read", "tools:write", "tools:execute",
        "traces:read", "evaluations:read", "evaluations:write",
        "governance:read", "governance:approve", "governance:write",
        "analytics:read", "settings:read", "settings:write",
        "assistant:use",
    },
    "Developer": {
        "agents:read", "agents:write", "agents:execute",
        "context:read", "context:write",
        "workflows:read", "workflows:write", "workflows:execute",
        "tools:read", "tools:write", "tools:execute",
        "traces:read", "evaluations:read", "evaluations:write",
        "governance:read", "analytics:read", "settings:read",
        "assistant:use",
    },
    "Agent Operator": {
        "agents:read", "agents:execute",
        "context:read", "workflows:read", "workflows:execute",
        "tools:read", "tools:execute", "traces:read",
        "evaluations:read", "governance:read", "analytics:read",
        "assistant:use",
    },
    "Viewer": {
        "agents:read", "context:read", "workflows:read",
        "tools:read", "traces:read", "evaluations:read",
        "governance:read", "analytics:read",
    },
}


def hash_password(password: str) -> str:
    pw_bytes = password.encode("utf-8")[:72]
    return bcrypt.hashpw(pw_bytes, bcrypt.gensalt()).decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    try:
        pw_bytes = password.encode("utf-8")[:72]
        return bcrypt.checkpw(pw_bytes, password_hash.encode("utf-8"))
    except Exception:
        return False


def _hash_refresh_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def create_access_token(user_id: str, email: str) -> str:
    expire = datetime.now(timezone.utc) + timedelta(minutes=settings.access_token_expire_minutes)
    payload = {"sub": user_id, "email": email, "type": "access", "exp": expire}
    return jwt.encode(payload, settings.contextos_secret_key, algorithm="HS256")


def issue_refresh_token(
    db: Session,
    user_id: str,
    family_id: Optional[str] = None,
) -> Tuple[str, RefreshToken]:
    raw = f"ctx_rt_{secrets.token_urlsafe(48)}"
    rt = RefreshToken(
        user_id=user_id,
        token_hash=_hash_refresh_token(raw),
        family_id=family_id or str(uuid.uuid4()),
        expires_at=datetime.now(timezone.utc) + timedelta(days=settings.refresh_token_expire_days),
    )
    db.add(rt)
    db.flush()
    return raw, rt


def rotate_refresh_token(db: Session, raw_token: str) -> Tuple[User, str, str]:
    token_hash = _hash_refresh_token(raw_token)
    rt = db.query(RefreshToken).filter(RefreshToken.token_hash == token_hash).first()
    if not rt:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid refresh token")

    now = datetime.now(timezone.utc)
    if rt.revoked_at is not None:
        # Token reuse detected: revoke entire family!
        db.query(RefreshToken).filter(
            RefreshToken.family_id == rt.family_id,
            RefreshToken.revoked_at.is_(None),
        ).update({"revoked_at": now})
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token reuse detected; session revoked",
        )

    expires_at = rt.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at <= now:
        rt.revoked_at = now
        db.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh token expired")

    user = db.query(User).filter(User.id == rt.user_id, User.is_active == True).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User inactive or not found")

    new_raw, new_rt = issue_refresh_token(db, user.id, family_id=rt.family_id)
    rt.revoked_at = now
    rt.replaced_by_id = new_rt.id
    db.commit()

    access_token = create_access_token(user.id, user.email)
    return user, access_token, new_raw


def revoke_refresh_token(db: Session, raw_token: Optional[str], user_id: Optional[str] = None) -> None:
    now = datetime.now(timezone.utc)
    if raw_token:
        token_hash = _hash_refresh_token(raw_token)
        rt = db.query(RefreshToken).filter(RefreshToken.token_hash == token_hash).first()
        if rt:
            db.query(RefreshToken).filter(
                RefreshToken.family_id == rt.family_id,
                RefreshToken.revoked_at.is_(None),
            ).update({"revoked_at": now})
            db.commit()
    elif user_id:
        db.query(RefreshToken).filter(
            RefreshToken.user_id == user_id,
            RefreshToken.revoked_at.is_(None),
        ).update({"revoked_at": now})
        db.commit()


def decode_token(token: str) -> dict:
    try:
        payload = jwt.decode(token, settings.contextos_secret_key, algorithms=["HS256"])
        if payload.get("type") not in (None, "access"):
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token type")
        return payload
    except jwt.ExpiredSignatureError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session expired. Please sign in again.",
        ) from exc
    except jwt.PyJWTError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid authentication token",
        ) from exc


def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security),
    db: Session = Depends(get_db),
) -> User:
    if not credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication credentials required",
        )
    payload = decode_token(credentials.credentials)
    user = db.query(User).filter(User.id == payload.get("sub")).first()
    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found or inactive")
    return user


def get_org_context(
    x_organization_id: Optional[str] = Header(default=None, alias="X-Organization-Id"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Tuple[User, Organization, OrganizationMember]:
    query = db.query(OrganizationMember).filter(OrganizationMember.user_id == current_user.id)
    if x_organization_id:
        membership = query.filter(OrganizationMember.organization_id == x_organization_id).first()
    else:
        membership = query.first()

    if not membership:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="User does not belong to the requested organization",
        )
    org = db.query(Organization).filter(Organization.id == membership.organization_id).first()
    if not org:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Organization not found")
    return current_user, org, membership


def has_permission(role_name: str, permission: str, db: Optional[Session] = None) -> bool:
    perms = ROLE_PERMISSIONS.get(role_name)
    if perms is None and db is not None:
        role = db.query(Role).filter(Role.name == role_name).first()
        if role:
            perms = set(role.permissions_json or [])
    if not perms:
        return False
    return "*" in perms or permission in perms


def require_permission(permission: str):
    def _checker(
        ctx: Tuple[User, Organization, OrganizationMember] = Depends(get_org_context),
        db: Session = Depends(get_db),
    ) -> Tuple[User, Organization, OrganizationMember]:
        _, _, membership = ctx
        if not has_permission(membership.role_name, permission, db):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Missing required permission: {permission} (role: {membership.role_name})",
            )
        return ctx

    return _checker
