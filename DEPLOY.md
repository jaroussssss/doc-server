# Déploiement DocServer sur PlanetHoster N0C

Cible : `docs.tempcestlouisquirac.fr` (sous-domaine) ou autre sous-domaine de ton choix.

## Pré-requis (à faire UNE FOIS)

### 1. Créer le sous-domaine DNS

Dans **cPanel** N0C → `Domains` → `Subdomains` :
- Subdomain : `docs`
- Domain : `tempcestlouisquirac.fr`
- Document Root : laisse `/home/dhehgxzkwa/docs.tempcestlouisquirac.fr` (default)

(Si tu préfères `tempcestlouisquirac.fr/docs` sans sous-domaine, ignore cette étape — voir variante en bas.)

### 2. Créer l'app Passenger

Dans **cPanel** N0C → `Software` → `Setup Node.js App` → `CREATE APPLICATION` :

| Champ | Valeur |
|---|---|
| Node.js version | `20.x` |
| Application mode | `Production` |
| Application root | `doc-server` |
| Application URL | `docs.tempcestlouisquirac.fr` (depuis dropdown) |
| Application startup file | `server.js` |
| Passenger log file | (laisser default) |

**Environment variables** (cliquer + ADD) :
- `NODE_ENV` = `production`
- `SITE_TITLE` = `Docs Nonchalance`
- `SITE_SUBTITLE` = `Documentation centralisée`

> ⚠️ Ne mets PAS `PORT` — Passenger l'injecte automatiquement.

Cliquer **CREATE**. Note la `passenger_app_env` line affichée (ex: `source /home/dhehgxzkwa/nodevenv/doc-server/20/bin/activate`).

## Déploiement initial (commande SSH unique)

Depuis ton terminal Mac (ou ta machine SSH) :

```bash
ssh dhehgxzkwa@209.16.158.143 << 'EOF'
cd ~
[ -d doc-server ] || git clone https://github.com/jaroussssss/doc-server.git
cd doc-server
git pull --ff-only
npm install --production --no-audit --no-fund
mkdir -p tmp pages hosted backup
touch tmp/restart.txt
echo "✓ Deploy OK — Passenger restart triggered"
echo ""
echo "Vérifier : https://docs.tempcestlouisquirac.fr"
EOF
```

## Mises à jour (commande SSH unique)

Une fois le déploiement initial fait, pour pousser une nouvelle version :

```bash
# 1. Push le code en local
cd D:/Projects/DocServer
git add -A && git commit -m "ton message" && git push docserver HEAD:main

# 2. Pull + restart sur le serveur
ssh dhehgxzkwa@209.16.158.143 'cd ~/doc-server && git pull --ff-only && npm install --production --silent && touch tmp/restart.txt && echo OK'
```

## Vérification post-deploy

```bash
# Test depuis ta machine
curl -I https://docs.tempcestlouisquirac.fr
# Doit retourner HTTP 200 + header X-Powered-By: Phusion Passenger

# Liste des pages disponibles
curl -s https://docs.tempcestlouisquirac.fr/api/hosted | head
```

## Debug si 503 / app down

```bash
ssh dhehgxzkwa@209.16.158.143 'tail -50 ~/doc-server/logs/passenger.log 2>/dev/null || tail -50 ~/doc-server/stderr.log 2>/dev/null'
```

Ou via cPanel → Setup Node.js App → cliquer le crayon de l'app → voir les logs.

## Variante : path sur tempcestlouisquirac.fr (sans sous-domaine)

Dans cPanel Setup Node.js App, mets `Application URL = tempcestlouisquirac.fr/docs`. Mais ATTENTION : ça collisionne avec la racine déjà servie par DriveTempServer. Passenger N0C ne sait pas faire de path-routing entre 2 apps Node sur le même domaine — il te faudra soit :
- Modifier DriveTempServer pour qu'il reverse-proxy `/docs/*` vers DocServer (interne)
- Ou rester en sous-domaine (recommandé, beaucoup plus simple)

## Sécurité

- Aucun secret dans le repo (`hosted/`, `backup/`, `hosted.json`, `.env*` gitignored)
- Permissions cPanel : assure-toi que `~/doc-server` n'est pas dans `public_html/` (Passenger app root = hors web root)
- Le `/host` endpoint accepte des HTMLs arbitraires : il y a déjà une CSP sandbox côté serveur (voir server.js), mais limite l'accès via auth si tu veux le restreindre.
