# HSC 30 — Qui vient ?

Petit site statique (hébergé sur GitHub Pages) pour organiser la venue à la
**HomeStory Cup 30** (8–11 avril 2027, SnowWorld Neuss) :

- `index.html` : inscription (pseudo Discord, mot de passe, jours et nuits de présence,
  trajet aller/retour selon le moyen de transport, hôtel)
- `recap.html` : récapitulatif (tableau des présences, covoiturage avec places
  libres, trajets par moyen de transport, regroupement par hôtel, export CSV)

## Comment marche la base de données ?

GitHub Pages ne sert que des fichiers statiques : il n'y a pas de serveur pour
stocker les données. Le site appelle donc directement **[Supabase](https://supabase.com)**
(une base PostgreSQL hébergée, offre gratuite largement suffisante) depuis le navigateur.

Sécurité :
- la table `participants` n'est **pas** accessible directement (RLS activé, aucune policy) ;
- le site passe uniquement par 5 fonctions SQL (`check_access`, `list_participants`,
  `get_participant`, `save_participant`, `delete_participant`) ;
- un **code d'accès partagé**, vérifié par la base, est exigé pour lire ou écrire quoi que ce soit ;
- la base **vérifie et nettoie** tout ce qui est enregistré (champs connus, formats, longueurs) ;
- les pages échappent tout texte saisi, ont une **Content-Security-Policy** stricte (aucun script
  externe ni inline), et l'export CSV neutralise les formules (`=`, `+`, `-`, `@`) ;
- les mots de passe sont stockés **chiffrés (bcrypt)**, jamais en clair, et ne sont jamais renvoyés ;
- pour modifier ou supprimer une inscription, il faut le bon couple **pseudo + mot de passe**.

> Tant que Supabase n'est pas configuré, le site tourne en **mode démo** :
> les données restent dans le navigateur (localStorage). Pratique pour tester.

## Mise en place (≈ 10 minutes)

### 1. Supabase
1. Crée un compte et un projet sur <https://supabase.com> (région Europe de préférence).
2. Va dans **SQL Editor → New query**, colle le contenu de `supabase/schema.sql` et clique **Run**.
3. Définis le **code d'accès** partagé (à donner sur le Discord) avec une nouvelle requête :
   ```sql
   select public.set_access_code('ton-code');
   ```
   Le code n'est jamais écrit dans le dépôt (qui est public) : il est stocké chiffré dans la base.
   Sans le bon code, la base refuse toute lecture et toute écriture. Il n'est pas sensible
   à la casse. Pour le changer, relance la même requête : tout le monde devra saisir le nouveau.
4. Va dans **Project Settings → API** (ou **API Keys**) et récupère :
   - le **Project URL** (`https://xxxx.supabase.co`)
   - la clé **anon** / **publishable** (cette clé est faite pour être publique ;
     ne mets **jamais** la clé `service_role` / `secret` dans le site).
5. Renseigne-les dans `assets/config.js` :
   ```js
   supabaseUrl: "https://xxxx.supabase.co",
   supabaseAnonKey: "sb_publishable_…",   // ou l'ancienne clé anon "eyJ…"
   ```

### 2. GitHub Pages
```bash
git init
git add .
git commit -m "Site HSC 30"
git branch -M main
git remote add origin git@github.com:<toi>/hsc-fr-2027.git
git push -u origin main
```
Puis sur GitHub : **Settings → Pages → Build and deployment → Source : Deploy from a branch**,
branche `main`, dossier `/ (root)`. Le site sera disponible sur
`https://<toi>.github.io/hsc-fr-2027/` au bout d'une minute.

## Personnaliser

Tout est dans `assets/config.js` : nom de l'évènement, adresse, liste des jours et des nuits proposés.

## Tester en local

```bash
python3 -m http.server 8000
# puis ouvrir http://localhost:8000
```

## Administration

Dans Supabase → **Table Editor → participants**, tu vois toutes les inscriptions
et tu peux corriger ou supprimer une ligne. Pour un export complet :
bouton **Export to CSV**.

Quelqu'un a oublié son mot de passe ? Dans **SQL Editor** :
```sql
update public.participants
set password_hash = extensions.crypt('nouveau-mot-de-passe', extensions.gen_salt('bf'))
where lower(pseudo) = lower('LePseudo');
```

## Structure

```
index.html            formulaire d'inscription
recap.html            page récapitulative
assets/config.js      configuration (Supabase + dates)
assets/db.js          accès aux données (Supabase ou mode démo)
assets/form.js        logique du formulaire
assets/recap.js       logique du récapitulatif
assets/style.css      styles
supabase/schema.sql   schéma de la base + fonctions
```
