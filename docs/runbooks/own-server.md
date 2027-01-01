# Run Card tracker on your own server

Everything runs on one Linux server with Docker: the customer app, the shop
pages, the API, its background jobs, PostgreSQL, HTTPS, and a daily backup. The
files are in [`../../deploy`](../../deploy).

| Address | What opens |
| --- | --- |
| `app.DOMAIN` | Customer app |
| `admin.DOMAIN` | Shop pages |
| `api.DOMAIN` | API |

## 1. What you need

- A server with Ubuntu 24.04, 4 GB of memory, 40 GB of disk, and a public IPv4
  address. Building the pages needs the memory.
- A domain.
- An email sending service (SMTP). Sign-up and password codes need it, and many
  server providers block sending mail directly.

## 2. Prepare

1. At the domain's DNS settings, add four `A` records to the server's IPv4
   address: `@`, `app`, `admin`, and `api`.
2. In the server provider's firewall, allow only 22 (SSH), 80, and 443. Sign in
   with an SSH key.
3. Follow the email service's steps to verify the domain (SPF and DKIM records).
4. On the server, install Docker and get the code:

   ```bash
   curl -fsSL https://get.docker.com | sh
   git clone https://github.com/FibonacciSeq/Card-tracker.git
   cd Card-tracker/deploy
   cp .env.example .env && chmod 600 .env
   nano .env    # create each secret with: openssl rand -hex 32
   ```

Use letters and digits only in the two database passwords; they become part of
an address. `openssl rand -hex 32` does that.

## 3. Start it without customers

```bash
docker compose up -d --build
docker compose ps -a     # migrate says "Exited (0)", the rest say "Up"
```

Open `https://admin.DOMAIN` and `https://app.DOMAIN`. The shops appear after the
next step.

## 4. Move the live data from Neon

Do a practice move first, check the result, then repeat these steps for the real
one. Each run replaces **all** data on the new server.

Both sides must have the same migration. Compare `select version_num from
alembic_version;` on Neon and here.

1. For the real move, stop changes on the old site first: in Vercel, pause
   `cardtracker-api`. Anything saved there after this step is not moved.
2. On the server, with the **direct** (not pooled) connection string from Neon:

   ```bash
   docker compose stop api expiry notifications scryfall-pricing backup
   docker compose exec db dropdb -U cardtracker_owner --force cardtracker
   docker compose exec db createdb -U cardtracker_owner cardtracker
   docker compose exec db sh /docker-entrypoint-initdb.d/20-grants.sh
   docker compose run --rm migrate
   read -rs NEON_URL && export NEON_URL    # paste the string, press Enter
   docker compose exec -T -e NEON_URL db sh /move-data.sh
   unset NEON_URL
   docker compose up -d
   ```

   It must end with "The data is moved". After an error, repeat the whole block.

3. Compare the number of shops, cards, stock rows, and holds with Neon. Sign in
   to a shop, place a hold as a customer, and confirm it. Request a password
   reset and check that the email arrives.

Passwords move with the data. Everyone has to sign in again, unless `JWT_SECRET`
is the one used on Vercel.

## 5. Switch over

- **Android app:** installed copies call `cardtracker-api.vercel.app`, and that
  address is fixed inside them. Change both addresses in
  `.github/workflows/android.yml`, build and publish a new version, and keep the
  old API address forwarding to `https://api.DOMAIN` until customers have updated.
- **Printed shop codes and shared links** open `cardtracker-app.vercel.app`.
  Redirect it to `https://app.DOMAIN`, and ask shops to print the new code.
- Keep Neon for at least two weeks, but do not write to it. Going back to it
  loses what was saved on the new server.

## 6. Look after it

| Task | Command, in `deploy/` |
| --- | --- |
| Update | `git pull && docker compose up -d --build` |
| See problems | `docker compose logs --tail 100 api` |
| Backup now | `docker compose exec backup sh /backup.sh now` |
| Server updates | `sudo apt update && sudo apt upgrade`, every month |

`deploy/backups/` keeps 14 days, **on the same server**. Also turn on the
provider's server backups, or copy the folder elsewhere, or a lost server takes
the backups with it. Watch `https://api.DOMAIN/health` with an uptime service.

To restore, pick a file and run:

```bash
docker compose stop api expiry notifications scryfall-pricing
docker compose exec backup pg_restore -d cardtracker --clean --if-exists \
  --exit-on-error /backups/FILE.dump
docker compose up -d
```
