import re
from typing import List
from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.auth import (
    create_access_token,
    get_current_user,
    hash_password,
    issue_refresh_token,
    revoke_refresh_token,
    rotate_refresh_token,
    verify_password,
)
from app.config import get_settings
from app.database import get_db
from app.models import (
    AuditLog,
    ModelPricing,
    Organization,
    OrganizationMember,
    SecurityPolicy,
    User,
)
from app.rate_limit import limiter
from app.schemas import (
    LoginRequest,
    LogoutRequest,
    OrganizationCreate,
    OrganizationOut,
    RefreshRequest,
    RegisterRequest,
    TokenResponse,
    UserOut,
)

router = APIRouter(prefix="/api", tags=["Auth & Organizations"])
settings = get_settings()


def _slugify(name: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or "org"
    return base


def _seed_org_defaults(db: Session, org_id: str) -> None:
    defaults = [
        ("NVIDIA", "meta/llama-3.1-70b-instruct", 0.0007, 0.0021),
        ("NVIDIA", "meta/llama-3.1-8b-instruct", 0.0002, 0.0006),
        ("NVIDIA", "nvidia/llama-3.1-nemotron-70b-instruct", 0.00075, 0.0022),
    ]
    for prov, mname, pin, pout in defaults:
        db.add(
            ModelPricing(
                organization_id=org_id,
                provider=prov,
                model_name=mname,
                input_cost_per_1k=pin,
                output_cost_per_1k=pout,
            )
        )
    db.add(
        SecurityPolicy(
            organization_id=org_id,
            name="Collection-Level RBAC Enforcement",
            description="Block agents from querying context collections outside their explicit context_permissions.",
            policy_type="Context Access",
            enforcement="enforce",
            is_enabled=True,
        )
    )


def _build_user_out(db: Session, user: User) -> UserOut:
    memberships = (
        db.query(OrganizationMember, Organization)
        .join(Organization, OrganizationMember.organization_id == Organization.id)
        .filter(OrganizationMember.user_id == user.id)
        .all()
    )
    orgs: List[OrganizationOut] = []
    for m, o in memberships:
        orgs.append(
            OrganizationOut(
                id=o.id,
                name=o.name,
                slug=o.slug,
                plan=o.plan,
                environment=o.environment,
                role_name=m.role_name,
                created_at=o.created_at,
            )
        )
    return UserOut(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        avatar_initials=user.avatar_initials,
        organizations=orgs,
    )


@router.post("/auth/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
@limiter.limit(settings.rate_limit_auth)
def register(request: Request, payload: RegisterRequest, db: Session = Depends(get_db)):
    clean_email = payload.email.strip().lower()
    clean_name = payload.full_name.strip()
    if not clean_name:
        raise HTTPException(status_code=400, detail="Full name is required")
    if "@" not in clean_email or "." not in clean_email.split("@")[-1]:
        raise HTTPException(status_code=400, detail="Please enter a valid email address")

    existing = db.query(User).filter(User.email == clean_email).first()
    if existing:
        raise HTTPException(status_code=400, detail="Email is already registered")

    name_parts = clean_name.split()
    initials = "".join(part[0].upper() for part in name_parts[:2]) or "U"
    user = User(
        email=clean_email,
        full_name=clean_name,
        password_hash=hash_password(payload.password),
        avatar_initials=initials,
    )
    db.add(user)
    db.flush()

    clean_org = (payload.organization_name or "").strip()
    org_name = clean_org or f"{name_parts[0]}'s Workspace"
    base_slug = _slugify(org_name)
    slug = base_slug
    counter = 1
    while db.query(Organization).filter(Organization.slug == slug).first():
        slug = f"{base_slug}-{user.id[:6]}-{counter}"
        counter += 1

    org = Organization(name=org_name, slug=slug, plan="enterprise", environment="production")
    db.add(org)
    db.flush()

    db.add(
        OrganizationMember(
            organization_id=org.id,
            user_id=user.id,
            role_name="Organization Owner",
        )
    )
    _seed_org_defaults(db, org.id)
    db.add(
        AuditLog(
            organization_id=org.id,
            event="User Registered",
            actor_user=user.full_name,
            agent_name="-",
            resource=org.name,
            action="auth:register",
            result="success",
        )
    )
    refresh_raw, _ = issue_refresh_token(db, user.id)
    db.commit()
    db.refresh(user)

    token = create_access_token(user.id, user.email)
    return TokenResponse(
        access_token=token,
        refresh_token=refresh_raw,
        expires_in=settings.access_token_expire_minutes * 60,
        user=_build_user_out(db, user),
    )


@router.post("/auth/login", response_model=TokenResponse)
@limiter.limit(settings.rate_limit_auth)
def login(request: Request, payload: LoginRequest, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == payload.email.strip().lower()).first()
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    if not user.is_active:
        raise HTTPException(status_code=403, detail="User account is disabled")

    refresh_raw, _ = issue_refresh_token(db, user.id)
    db.commit()
    token = create_access_token(user.id, user.email)
    return TokenResponse(
        access_token=token,
        refresh_token=refresh_raw,
        expires_in=settings.access_token_expire_minutes * 60,
        user=_build_user_out(db, user),
    )


@router.post("/auth/refresh", response_model=TokenResponse)
@limiter.limit(settings.rate_limit_auth)
def refresh_session(request: Request, payload: RefreshRequest, db: Session = Depends(get_db)):
    user, access_token, new_refresh = rotate_refresh_token(db, payload.refresh_token)
    return TokenResponse(
        access_token=access_token,
        refresh_token=new_refresh,
        expires_in=settings.access_token_expire_minutes * 60,
        user=_build_user_out(db, user),
    )


@router.post("/auth/logout")
def logout(
    payload: LogoutRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    revoke_refresh_token(db, payload.refresh_token, user_id=current_user.id)
    return {"status": "logged_out"}


@router.get("/auth/me", response_model=UserOut)
def me(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return _build_user_out(db, current_user)


@router.get("/organizations", response_model=List[OrganizationOut])
def list_organizations(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return _build_user_out(db, current_user).organizations


@router.post("/organizations", response_model=OrganizationOut, status_code=status.HTTP_201_CREATED)
def create_organization(
    payload: OrganizationCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    clean_name = payload.name.strip()
    base_slug = _slugify(clean_name)
    slug = base_slug
    counter = 1
    while db.query(Organization).filter(Organization.slug == slug).first():
        slug = f"{base_slug}-{current_user.id[:5]}-{counter}"
        counter += 1

    org = Organization(
        name=clean_name,
        slug=slug,
        plan=payload.plan,
        environment=payload.environment,
    )
    db.add(org)
    db.flush()
    db.add(
        OrganizationMember(
            organization_id=org.id,
            user_id=current_user.id,
            role_name="Organization Owner",
        )
    )
    _seed_org_defaults(db, org.id)
    db.add(
        AuditLog(
            organization_id=org.id,
            event="Organization Created",
            actor_user=current_user.full_name,
            agent_name="-",
            resource=org.name,
            action="organization:create",
            result="success",
        )
    )
    db.commit()
    db.refresh(org)
    return OrganizationOut(
        id=org.id,
        name=org.name,
        slug=org.slug,
        plan=org.plan,
        environment=org.environment,
        role_name="Organization Owner",
        created_at=org.created_at,
    )
