# Cartunez website

The Cartunez shop and portfolio site for **cartunez.in**. It is a static site served by nginx in a Docker container, behind the server's own (system) nginx, which handles the domain and HTTPS.

```
site/                       the built website that nginx serves (do not edit by hand)
web/                        the site's source: web/src (pages' assets), web/tools/build.py, web/tools/legacy-data.json
tools/hero3d/               source of the 3D studio car (three.js), builds web/src/assets/js/hero3d.js
Dockerfile                  nginx:alpine image that serves site/
nginx/container.conf        nginx config inside the container (pretty URLs, caching, 404 page)
docker-compose.yml          runs the container on 127.0.0.1:8080
nginx/cartunez.in.conf      system nginx site for cartunez.in (reverse proxy to :8080)
.github/workflows/deploy.yml  redeploys on every push to main
```

To change the site: edit `web/tools/legacy-data.json` (parts, prices, builds, services, FAQ) or `web/src`, then run `python3 web/tools/build.py --out site` and push. The shop sends orders to WhatsApp until `web/src/assets/js/config.js` gets a Medusa URL and key; see `web/README.md`.

How it works: you push to `main`, GitHub Actions connects to the VPS over SSH, pulls the new code into `/opt/cartunez` and runs `docker compose up -d --build`. The system nginx forwards cartunez.in to the container, so a deploy needs no nginx change.

---

## 1. First-time server setup (once)

Tested on Ubuntu 22.04 / 24.04. Run these on the VPS as a user with sudo.

### 1.1 Install packages

```bash
sudo apt update
sudo apt install -y nginx git curl certbot python3-certbot-nginx ca-certificates
curl -fsSL https://get.docker.com | sudo sh      # Docker Engine + compose plugin
sudo usermod -aG docker $USER                    # then log out and back in
docker compose version                           # should print a version
```

### 1.2 Repository access

This repository is **public**, so the server can clone it over HTTPS with no key. If you make it private later, add a read-only deploy key: run `ssh-keygen -t ed25519 -f ~/.ssh/cartunez_repo -N ""` on the VPS, paste `~/.ssh/cartunez_repo.pub` into **Settings > Deploy keys** (write access off), and switch the server's remote with `git -C /opt/cartunez remote set-url origin git@github.com:alpesh15gb/CartunezxClaude.git`.

### 1.3 Clone and start the site

```bash
sudo mkdir -p /opt/cartunez && sudo chown $USER:$USER /opt/cartunez
git clone https://github.com/alpesh15gb/CartunezxClaude.git /opt/cartunez
cd /opt/cartunez
docker compose up -d --build
curl -I http://127.0.0.1:8080/      # expect HTTP/1.1 200 OK
```

### 1.4 System nginx site

```bash
sudo cp /opt/cartunez/nginx/cartunez.in.conf /etc/nginx/sites-available/cartunez.in
sudo ln -sf /etc/nginx/sites-available/cartunez.in /etc/nginx/sites-enabled/cartunez.in
sudo nginx -t && sudo systemctl reload nginx
```

If `/etc/nginx/sites-enabled/default` also claims port 80 for every name, it is fine to leave; the cartunez.in names match this site first.

### 1.5 Point the domain at the VPS (DNS)

At the place where cartunez.in's DNS is managed, set:

| Type | Name | Value |
|------|------|-------|
| A | `@` (cartunez.in) | your VPS's public IPv4 |
| A | `www` | your VPS's public IPv4 |

Remove any other A, AAAA or CNAME records for `@` and `www` that point elsewhere. **This replaces the shop's current website at cartunez.in.** Leave MX and TXT records alone so email keeps working. Check with `dig +short cartunez.in` until it shows the VPS IP.

### 1.6 HTTPS

Once DNS points at the VPS:

```bash
sudo certbot --nginx -d cartunez.in -d www.cartunez.in --redirect
```

Certbot adds the HTTPS block and renews by itself.

---

## 2. Automatic deploys from GitHub

### 2.1 A key that lets GitHub Actions log in to the VPS

On the VPS:

```bash
ssh-keygen -t ed25519 -f ~/.ssh/github_actions -N "" -C "github-actions-deploy"
cat ~/.ssh/github_actions.pub >> ~/.ssh/authorized_keys
chmod 600 ~/.ssh/authorized_keys
cat ~/.ssh/github_actions        # the PRIVATE key, for the secret below only
```

### 2.2 Repository secrets

In GitHub: this repository, **Settings > Secrets and variables > Actions > New repository secret**. Add:

| Secret | Value |
|--------|-------|
| `VPS_HOST` | the VPS IP address (or hostname) |
| `VPS_USER` | the Linux user you used above (it must be in the `docker` group and own `/opt/cartunez`) |
| `VPS_SSH_KEY` | the whole private key printed by `cat ~/.ssh/github_actions`, including the BEGIN and END lines |
| `VPS_PORT` | optional, only if SSH is not on port 22 |

Paste the private key only into GitHub's secret box. Never share it in chat or email. After saving it you can delete the printed copy from your terminal history.

### 2.3 Check a deploy worked

1. Push any change to `main`, or open **Actions > Deploy to VPS > Run workflow**.
2. In **Actions**, the run should turn green, and its last log line reads `site answered with HTTP 200`.
3. Open https://cartunez.in and reload (Ctrl+Shift+R on a computer).

On the server you can also check:

```bash
docker ps --filter name=cartunez-site     # STATUS shows "Up ... (healthy)"
docker logs --tail 50 cartunez-site
```

---

## Updating the site

Edit files in `site/`, commit and push to `main`. The workflow redeploys in about a minute.

## Rolling back

```bash
cd /opt/cartunez
git log --oneline -5
git reset --hard <older-commit>
docker compose up -d --build
```

The next push to `main` deploys `main` again.
