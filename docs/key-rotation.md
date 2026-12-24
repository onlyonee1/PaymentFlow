# Key Rotation Guide

This document describes how to rotate the cryptographic keys and secrets
associated with the **admin** and **pauser** roles that govern the emergency
pause mechanism (see [`docs/contract-emergency.md`](./contract-emergency.md)).

The two roles are intentionally separate (issue #907) so that an operational
responder can be granted pause authority without holding upgrade rights, and
so that each key can be rotated on its own schedule and blast-radius profile.

---

## Roles and their keys

| Role          | Purpose                            | Key type         | Rotation frequency |
|---------------|------------------------------------|------------------|--------------------|
| `pauser`      | Emergency pause / unpause          | Service-account credential or signing key | Per on-call rotation or on compromise |
| `admin`       | Upgrade + all pause capabilities   | High-trust signing key                    | Quarterly or on compromise            |

Because the two roles are distinct, compromising a `pauser` key does **not**
expose upgrade authority. Rotate them independently.

---

## Admin key rotation

The admin key grants upgrade rights. Treat it with the same care as a
production deploy credential.

### Steps

1. **Generate a new admin key.**

   ```bash
   # Example: generate a new 256-bit secret
   openssl rand -hex 32
   ```

2. **Store the new key** in your secrets manager (e.g. AWS Secrets Manager,
   HashiCorp Vault, GitHub Encrypted Secrets) under the existing secret name
   before removing the old one.

3. **Deploy the updated secret** to all services that hold the admin role.
   Use a rolling deploy so the old key remains valid during the transition.

4. **Verify** that at least one service has picked up the new key and can
   perform a no-op admin action (e.g. a health probe that uses the admin
   credential without side effects).

5. **Revoke the old key.** Remove it from the secrets manager and from all
   environment variables.

6. **Audit** — confirm a `SYSTEM_UPGRADED` or equivalent admin-role event
   appears in the audit log signed by the new key to prove it is active.

7. **Document** the rotation in your incident or change management system with
   the timestamp and the initiating engineer.

### Rollback

If the new admin key is incorrect or unreachable, the old key remains valid
until step 5. Re-inject the old key to restore access while you debug.

---

## Pauser key rotation

The pauser key is lower-trust and can be rotated more frequently — for
example, at every on-call handover.

### Steps

1. **Generate a new pauser key.**

   ```bash
   openssl rand -hex 16
   ```

2. **Store the new key** in the secrets manager under the pauser-role secret
   name.

3. **Distribute** to the incoming on-call responder via your secrets-sharing
   workflow (e.g. 1Password team vault, AWS SSM Parameter Store with IAM-scoped
   access, etc.). Do **not** share via chat or email.

4. **Revoke the outgoing key** once the incoming responder confirms access.

5. **Test** that the new pauser key can call `pause()` in a staging environment.

6. **Audit** — verify a `SYSTEM_PAUSED` / `SYSTEM_UNPAUSED` test event appears
   in the audit log under the new pauser identity.

### Emergency rotation (key compromise)

If a pauser key is suspected to be compromised:

1. Immediately revoke the key from the secrets manager.
2. Rotate following the standard steps above, but skip the staging test if
   production is at risk — do the production rotation first.
3. Review the audit log for unexpected `SYSTEM_PAUSED` or `SYSTEM_UNPAUSED`
   events signed by the compromised key.
4. File an incident report.

Because the pauser key cannot call `upgrade()`, a compromised pauser key
cannot be used to deploy malicious code. The worst-case impact is an
unauthorised pause, which is recoverable via `ROLE_ADMIN` unpause.

---

## Separation of concerns

The deliberate role split (issue #907) means:

- **Rotating the pauser key does not affect upgrade authority.** An admin does
  not need to be involved in a routine pauser rotation.
- **Rotating the admin key does not affect pause operations.** On-call
  responders can continue pausing and unpausing while the admin key is in
  rotation.
- **Blast radius of a compromise is bounded by role.** A stolen pauser key
  cannot upgrade; a stolen admin key (while serious) cannot be confused with
  the narrower-scope pauser identity in audit logs.

---

## Secret naming conventions

| Secret name (suggested)  | Role    | Contents                            |
|--------------------------|---------|-------------------------------------|
| `PAUSE_ROLE_SECRET`      | pauser  | Signing key / HMAC secret for pauser identity |
| `ADMIN_ROLE_SECRET`      | admin   | Signing key / HMAC secret for admin identity  |

Store both in the same secrets manager but with separate IAM/RBAC policies:
grant on-call engineers read access to `PAUSE_ROLE_SECRET` only; restrict
`ADMIN_ROLE_SECRET` to the deployment pipeline and senior engineers.

---

## Related Documents

- [`docs/contract-emergency.md`](./contract-emergency.md) — Emergency pause
  procedures and role capabilities.
- [`docs/security.md`](./security.md) — Broader security model.
- [`docs/operator-runbooks.md`](./operator-runbooks.md) — General operator
  procedures.
