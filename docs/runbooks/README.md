# Operational runbooks

Runbooks are step-by-step guides for repeatable work. They are intentionally
separate from [`../architecture.md`](../architecture.md), which explains the
system, and [`../ROADMAP.md`](../ROADMAP.md), which explains what comes next.

| Runbook | Use it when |
| --- | --- |
| [Local development](local-development.md) | Bootstrapping the repository, running the API/admin/mobile apps, regenerating contracts, or running local checks |
| [Deployment and pre-pilot checks](deployment-pre-pilot.md) | Preparing a production-like deployment, running the pilot gates, or rolling back |
| [Your own server](own-server.md) | Running the whole platform on one server with your own domain, moving the live data there, backups, and updates |
| [Legacy SQL Server operation](legacy-sqlserver.md) | Applying the legacy T-SQL schema, running its containerized E2E check, or operating the scheduled import job |

Component READMEs remain the source of truth for feature scope and
configuration details: [`backend/README.md`](../../backend/README.md),
[`admin/README.md`](../../admin/README.md),
[`mobile/README.md`](../../mobile/README.md), and
[`legacy/README.md`](../../legacy/README.md).
