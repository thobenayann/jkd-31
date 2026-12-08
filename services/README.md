# Service d'envoi d'emails

Ce service gère l'envoi d'emails via Nodemailer, par un relais SMTP (Resend) ou,
à défaut, par la boîte SMTP de Gandi.

Le système envoie automatiquement **deux emails** :
1. **Email à l'administrateur** : Contient toutes les informations du formulaire de contact
2. **Email de confirmation** : Envoyé à la personne qui a soumis le formulaire pour confirmer la réception

## Configuration

### Variables d'environnement requises

#### Pour tous les environnements

- `SERVER_MAIL` : adresse d'expédition des mails en production (requis)
- `SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD` : relais SMTP. Pour Resend :
  `smtp.resend.com`, `resend`, et une clé API limitée à l'envoi sur le domaine.
  Les trois ensemble, sinon le relais est ignoré et un avertissement
  `[contact]` nomme celle qui manque.
- `SMTP_PORT` : port du relais (optionnel, défaut `465`, TLS dès la connexion).
  Sur un autre port, STARTTLS est obligatoire.
- `SERVER_MAIL_PASSWORD` : mot de passe de la boîte Gandi `SERVER_MAIL`. Sert
  seulement quand aucun relais n'est configuré.

#### Pour le développement

- `DEV_TEST_EMAIL` : Adresse email de test pour recevoir les emails admin (optionnel, défaut: `test@test.dev`)
- `DEV_TEST_EMAIL_CC` : Adresse email en copie pour le développement (optionnel)

#### Pour la production

- `ADMIN_MAIL` : Adresse email de l'administrateur principal (optionnel, défaut: `thobena.yann@orange.fr`)
- `ADMIN_MAIL_CC` : Adresse email en copie pour la production (optionnel)
- `QUARANTINE_MAIL` : seule adresse qui reçoit les messages suspects. Elle ne
  doit renvoyer ni vers le bureau ni vers sa redirection. Sans elle, les
  messages suspects sont retenus sans envoi et une erreur `[contact]` apparaît
  dans les logs. Hors production, la quarantaine est `DEV_TEST_EMAIL`.

#### Limitation de débit (Production et Preview)

- `RATE_LIMIT_SECRET` : secret aléatoire d'au moins 32 octets (`openssl rand -hex 32`).
  Sert de clé au HMAC des deux compteurs (IP, par bloc /64 en IPv6, et
  destinataire), et le SDK `@vercel/firewall` le lit aussi.
- Une règle du pare-feu Vercel : condition `@vercel/firewall` égale à `contact-form`,
  action Rate Limit, fenêtre fixe de 600 s, 5 requêtes, réponse 429.

Sans l'un des deux, le formulaire fonctionne sans limitation et un avertissement
`[contact]` apparaît dans les logs. Hors Vercel (dev, `next start` local, tests),
la limitation est ignorée.

## Structure

- `email.types.ts` : Types TypeScript pour les emails et la réponse de la server action
- `email-config.ts` : Configuration des emails selon l'environnement
- `email-transport.ts` : Implémentation du transporteur Nodemailer
- `smtp-settings.ts` : Choix du serveur SMTP (relais ou boîte Gandi), fonction pure testée
- `contact-rate-limit.ts` : Limitation de débit par IP hachée (pare-feu Vercel)
- `send-email.ts` : Server action du formulaire (validation, limitation, envoi des deux emails)
- `../lib/validation/contact.ts` : Schéma zod du formulaire, normalisation des caractères invisibles et détection du champ piège
- `../lib/contact-blocklist.ts` : Liste noire des domaines d'adresse (phishing avéré et répété), message jeté sans envoi
- `../lib/contact-screening.ts` : Tri des liens (message `clean` ou `suspect`), porté d'Hexoprint
- `../lib/safe-text.ts` : Désamorçage des liens dans le mail admin (`hxxps://piege[.]online`)
- `../lib/contact-admin-email.ts` : Objet, Reply-To, confirmation et destinataire (bureau ou quarantaine) selon le tri

## Templates React Email

- `emails/admin-contact-email.tsx` : Template pour l'email envoyé à l'administrateur
- `emails/confirmation-email.tsx` : Template pour l'email de confirmation à l'utilisateur

Les deux templates utilisent la charte graphique du site avec la couleur principale `#006599` (jkdBlue).

## Utilisation

```typescript
import { sendEmail } from '@/services/send-email';

const result = await sendEmail({
    firstName: 'John',
    lastName: 'Doe',
    email: 'john@example.com',
    phoneNumber: '+33123456789',
    message: 'Mon message',
    website: '', // champ piège, doit rester vide
});

switch (result.status) {
    case 'success': // envoyé (ou robot repéré, volontairement indiscernable)
    case 'invalid': // result.fieldErrors : un message par champ
    case 'rate_limited': // trop d'envois depuis cette IP
    case 'error': // échec SMTP, détail dans les logs serveur uniquement
}
```

Le payload est traité comme `unknown` : la server action est un point d'entrée
POST public, appelable sans passer par le formulaire.

## Configuration SMTP

| Source | Hôte | Port | Identifiant |
|---|---|---|---|
| Relais Resend (`SMTP_*` posées) | `smtp.resend.com` | `465`, TLS | `resend` et une clé API |
| Boîte Gandi (sans relais) | `mail.gandi.net` | `465`, TLS | `SERVER_MAIL` et son mot de passe |

Avec Resend, le domaine doit être vérifié chez Resend : DKIM `resend._domainkey`,
plus MX et SPF sur `send.jkd-selfdefense31.fr` (domaine d'enveloppe). La
réception par Resend (MX à la racine) reste **désactivée** : elle détournerait le
courrier de `contact@`.

## Fonctionnement

1. Lorsqu'un formulaire est soumis, le système :
   - Ignore en silence la soumission si le champ piège est rempli
   - Valide et normalise le payload (une seule adresse, tailles bornées, aucun champ inattendu)
   - Jette en silence un message dont l'adresse est sur la **liste noire**
     (`BLOCKED_EMAIL_DOMAINS`, domaine et sous-domaines) : aucun envoi, ni au
     bureau ni en quarantaine, même faux succès que le champ piège, et une
     ligne `contact_screening` au verdict `blocked` qui ne nomme que la règle.
     Pour une source de phishing avérée et répétée seulement : personne ne lit
     ces messages
   - Vérifie la limite de débit, uniquement pour une soumission valide : l'IP
     d'abord (pleine, rien n'est envoyé), puis le destinataire (plein, seule la
     confirmation est supprimée, le bureau reçoit toujours la demande)
   - Trie les liens du message : un lien vers un autre hôte que le site, ou un
     lien dans le nom ou le téléphone, rend le message suspect. Une ligne JSON
     `contact_screening` (verdict, motifs, hôtes, aucune donnée personnelle)
     part dans les logs, au niveau `warn` si le message est suspect
   - Génère l'email admin. Tout lien saisi hors du site y est désamorcé
     (`hxxps://piege[.]online`), aucune messagerie ne peut le rendre cliquable
   - Message propre : envoie cet email à `ADMIN_MAIL` (ou `DEV_TEST_EMAIL` en
     développement), et en copie à `ADMIN_MAIL_CC` (ou `DEV_TEST_EMAIL_CC`) si
     elle est configurée
   - Message suspect : **quarantaine**. L'email part à la seule
     `QUARANTINE_MAIL`, jamais au bureau ni en copie. Objet
     `[À VÉRIFIER] Message signalé sur le site ...`, différent après le préfixe
     pour que Gmail ne le range pas avec les messages propres, bandeau qui
     précise que le bureau ne l'a pas reçu, tous les liens désamorcés, pas de
     Reply-To, et **aucune confirmation** envoyée. Une vraie demande mal classée
     se transfère au bureau à la main. Sans `QUARANTINE_MAIL`, rien ne part
   - Message propre : génère et envoie l'email de confirmation à l'adresse de l'utilisateur

   Le visiteur reçoit la même réponse dans les deux cas : rien ne lui apprend
   que son message a été repéré.

2. Si l'envoi de l'email admin échoue, `{ status: 'error' }` est retourné, sans le détail SMTP
3. Si l'envoi de l'email de confirmation échoue, un succès est quand même retourné (l'email admin a été envoyé)
