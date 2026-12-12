# Anniversary site

## Run locally

1. Copy `.env.example` to `.env`.
2. Set `ADMIN_PASSWORD` to a unique password with at least 14 characters. Keep `.env` private.
3. Run `node server.js` from this folder.
4. Open `http://localhost:3000`. Sign in to manage content at `http://localhost:3000/admin`.

The username defaults to `admin`; set `ADMIN_USERNAME` in `.env` to change it. The admin page and editing API require a valid session. Public visitors can read the gift content but cannot change it.

Content and uploaded files are stored in the `data/` folder on the server. Keep that folder on a persistent disk and include it in backups. For public hosting, use HTTPS and a host that supports a persistent Node.js process and writable persistent storage. Do not publish the site by opening the HTML files directly or by using a static-only host.