# Quarantaine des messages suspects du formulaire de contact

7 décembre 2026. Suite de
[`2026-11-13-securite-formulaire-contact.md`](2026-11-13-securite-formulaire-contact.md).

## État des lieux

Entre le 25 novembre et le 7 décembre 2026, quatre messages du formulaire ont été
classés suspects. Le tri a fonctionné : objet `[À VÉRIFIER]`, liens désamorcés,
pas de Reply-To, pas de confirmation. Mais le code les envoyait quand même au
bureau, avec la copie.

| Reçu le | Nature | Lien du message |
|---|---|---|
| 25 nov. | Démarchage commercial | `caisse-tpe.fr` |
| 1er déc. | Phishing | `je-partage.online` |
| 1er déc. | Association réelle, offre de partenariat | Site de l'association |
| 7 déc. | Phishing, même texte et même téléphone que celui du 1er déc. | `dropshare.online` |

Les deux phishings viennent d'adresses jetables en `.my.id`. Le domaine du lien
change à chaque vague, le texte reste le même.

Demande de Yann le 7 décembre : les messages suspects ne doivent plus arriver dans
la boîte du bureau.

## Décision

| Message | Destinataires |
|---|---|
| Propre | `ADMIN_MAIL`, copie à `ADMIN_MAIL_CC`, confirmation au visiteur. Inchangé. |
| Suspect | `QUARANTINE_MAIL` seule. Jamais le bureau, jamais la copie. |
| Suspect, `QUARANTINE_MAIL` absente | Aucun envoi. Une erreur `[contact]` sans donnée saisie part dans les logs. |

Le visiteur reçoit la même réponse dans les trois cas. Une vraie demande mal classée
reste lisible en quarantaine et se transfère au bureau à la main.

Écarté :

| Option | Pourquoi |
|---|---|
| Bloquer les messages suspects | Un message sur quatre était une vraie demande. |
| Les stocker dans Sanity | Plus lourd pour environ un message par semaine. |
| Réutiliser `ADMIN_MAIL_CC` | La copie et la quarantaine sont deux rôles. Si la copie change de destinataire, la quarantaine ne doit pas suivre sans décision. |
| Envoyer au bureau si la quarantaine manque | L'objectif est que rien de suspect n'arrive au bureau, y compris après un oubli de configuration. |

## Réalisé

| Fichier | Changement |
|---|---|
| `lib/contact-admin-email.ts` | `routeAdminEmail` : fonction pure qui choisit les destinataires selon le tri, ou `null` pour retenir le message. Bandeau du mail suspect : précise que le bureau ne l'a pas reçu et qu'une vraie demande se transfère. |
| `services/email-config.ts`, `services/email.types.ts` | Champ `quarantine` : `QUARANTINE_MAIL` en production, sans valeur par défaut. `DEV_TEST_EMAIL` ailleurs. |
| `services/send-email.ts` | Branche le routage. Message retenu : erreur dans les logs, succès au visiteur. |
| `services/README.md` | Variable `QUARANTINE_MAIL` et parcours d'un message suspect. |

Tests ajoutés :

| Fichier | Tests | Ce qu'ils couvrent |
|---|---|---|
| `lib/contact-admin-email.test.ts` | 6 | Propre vers le bureau avec copie, suspect vers la seule quarantaine, quarantaine absente ou vide, verdict inattendu traité comme suspect, jamais le bureau pour un suspect, copie vide ignorée. |
| `services/send-email.test.ts` | 5 | Les trois formes de message vues en production partent en quarantaine sans copie, bandeau, message retenu sans envoi et sans donnée dans le log, message propre hors quarantaine, adresse de test hors production. |

## Vérifications

| Contrôle | Résultat |
|---|---|
| `pnpm test` | 16 fichiers, 242 tests, tous verts. Les 11 nouveaux échouaient avant le correctif. |
| `pnpm exec tsc --noEmit` | 0 erreur. |
| ESLint sur les fichiers modifiés | 0 problème. `pnpm lint` garde 2 erreurs antérieures, hors de ce lot (`components/ui/3d-card.tsx`, `hooks/use-media-query.ts`). |
| `pnpm build` | Build de production réussi. |

## Configuration

`QUARANTINE_MAIL` créée le 7 décembre 2026 dans Vercel, environnement Production,
sur accord de Yann. Elle doit exister avant le merge, sinon les messages suspects
seraient retenus sans être envoyés nulle part.

## Reste

| Action | Qui | Où |
|---|---|---|
| Au premier message suspect en production : vérifier que seule la quarantaine le reçoit | Yann | Boîte de quarantaine |
| Basculer l'envoi du formulaire sur Resend, la boîte SMTP de Gandi ne sera pas renouvelée | Yann et un agent | Resend, DNS Gandi, Vercel |
