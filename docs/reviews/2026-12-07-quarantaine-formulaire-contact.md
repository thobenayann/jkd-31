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

## Envoi par Resend

### État des lieux

La boîte SMTP de Gandi qui sert d'identifiant au formulaire coûte un abonnement
annuel pour quelques dizaines de mails, et elle est vide : la réception de
l'adresse du club passe par une redirection gratuite. Décision de Yann le
7 décembre : ne pas la renouveler et envoyer par Resend, où le club a déjà un
compte et un domaine.

| Point | Constat |
|---|---|
| Domaine chez Resend | Présent, région `us-east-1`, statut « Failed » : ses enregistrements DNS avaient été supprimés le 13 novembre, Resend ne servant plus à l'époque. |
| Code | Hôte `mail.gandi.net` écrit en dur dans `services/email-transport.ts`. |

### Choix

Garder nodemailer et passer par le SMTP de Resend plutôt que son SDK : l'envoi,
le logo joint et les tests restent les mêmes, et changer de prestataire devient une
affaire de configuration. Le domaine existant est gardé tel quel : le recréer en
Europe aurait demandé de le supprimer, pour un gain faible puisque Resend reste une
société américaine.

### Réalisé

| Où | Changement |
|---|---|
| `services/smtp-settings.ts` | Fonction pure : relais si `SMTP_HOST`, `SMTP_USER` et `SMTP_PASSWORD` sont posées, sinon la boîte Gandi. Relais incomplet : Gandi en attendant, et les noms des variables manquantes. Port 465 en TLS, STARTTLS imposé sur un autre port. Aucune valeur dans les erreurs. |
| `services/email-transport.ts` | Utilise ce réglage, avertissement `[contact]` si le relais est incomplet. |
| `services/README.md` | Variables du relais et enregistrements DNS de Resend. |
| DNS Gandi | Recréés sur accord de Yann : `resend._domainkey` TXT (clé copiée depuis Resend, 218 caractères), `send` MX `10 feedback-smtp.us-east-1.amazonses.com.` avec point final, `send` TXT `v=spf1 include:amazonses.com ~all`. TTL 300. Le MX de la racine, celui de `contact@`, n'a pas changé. |
| Resend | Vérification relancée. La réception par Resend (MX à la racine) reste désactivée. |
| Vercel | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER` en Production et sur toutes les branches Preview. |

`SMTP_PASSWORD`, la clé API, est créée et posée par Yann lui-même : elle ne passe
pas par un agent. Tant qu'elle manque, le site continue d'envoyer par Gandi.

Tests ajoutés : 8 dans `services/smtp-settings.test.ts`, 3 dans
`services/send-email.test.ts` (relais utilisé, Gandi sans relais, relais incomplet
signalé sans valeur).

### Accès à l'équipe Resend du club

Le seul membre de l'équipe Resend du club était l'adresse du club. Resend demande
un code de vérification avant de créer une clé ou d'inviter un membre, et l'envoie
à cette adresse : le code partait donc chez le bureau par la redirection. Décision :
inviter le compte Resend personnel de Yann en Admin. Resend accepte plusieurs
équipes par compte, on passe de l'une à l'autre en haut à gauche.

Déroulé du 7 décembre :

| Étape | Constat |
|---|---|
| Redirection de l'adresse du club élargie à la Gmail de Yann, sur son accord | Environ deux minutes, le temps de recevoir le code. Le destinataire d'origine est resté en place, aucun mail perdu. Remise à l'identique ensuite, vérifiée dans l'interface Gandi. |
| Première invitation | Envoyée à la forme sans point de l'adresse Gmail de Yann. Refusée à l'acceptation : Gmail ignore les points, Resend compare les adresses lettre à lettre, et le compte de Yann est enregistré avec le point. |
| Compte relais | Créé par Yann avec la forme sans point. Il accepte l'invitation, puis invite le compte habituel de Yann. Aucun code demandé cette fois, et rien n'est passé par la redirection. |
| Nettoyage | Compte relais retiré de l'équipe par Yann. |

Résultat : l'équipe du club compte l'adresse du club et le compte habituel de Yann,
tous deux Admin.

À retenir : pour inviter une adresse Gmail dans Resend, reprendre l'adresse exacte
du compte Resend, telle qu'elle s'affiche dans Settings, Team. Une forme équivalente
pour Gmail ne suffit pas.

### Clé API et test sur la preview

Clé API créée par Yann (permission « Sending access », limitée au domaine) et posée
par lui en `SMTP_PASSWORD`, type sensible, en Production et sur toutes les branches
Preview. Preview de `develop` (commit `ef704f7`) redéployée pour la prendre :
`jkd-31-mqxr24pkz-yann-pro.vercel.app`.

Deux envois réels depuis le formulaire, l'adresse du visiteur et `DEV_TEST_EMAIL`
étant la Gmail de Yann.

| Contrôle | Message propre | Message avec `https://partagepro.online/fr/b2b/jkd31` |
|---|---|---|
| Réponse au visiteur | « Email envoyé avec succès! » | Identique |
| Objet | `Nouveau message provenant du site jkd-selfdefense31.fr` | `[À VÉRIFIER] Message signalé sur le site jkd-selfdefense31.fr` |
| Destinataire | Boîte de test seule | Boîte de test seule (la quarantaine hors production) |
| Bandeau | « Email de test » | « Email de test », puis le bandeau de quarantaine |
| Confirmation au visiteur | Reçue | Aucune, tous dossiers compris |
| Journal Resend de l'équipe du club | Mail admin et confirmation « Delivered » | « Delivered » |
| SPF, DKIM, DMARC | `pass` | Non lu |

La lecture des en-têtes par l'agent a été bloquée par l'outil navigateur. Yann les a
lus lui-même dans la source du mail admin : SPF, DKIM et DMARC à `PASS`.

## Mise en production

PR #39 mergée dans `main` le 7 décembre 2026 à 23 h 08 sur décision de Yann
(commit de merge `23ab98c`).

### Premier message suspect en production

Reçu le 8 décembre à 4 h 56, environ six heures après le merge.

| Contrôle | Constat |
|---|---|
| Nature | Phishing de la même famille que ceux du 1er et du 7 décembre : adresse jetable en `.my.id`, prétexte d'une question sur les tarifs, lien vers une page « de détail ». Nouveau domaine : `drshare.online`. |
| Tri | Suspect, motif « lien vers un site extérieur au club ». |
| Objet | `[À VÉRIFIER] Message signalé sur le site jkd-selfdefense31.fr` |
| Destinataire | `QUARANTINE_MAIL` seule, aucune copie, d'après les en-têtes lus par Gmail. Le bureau ne l'a pas reçu. |
| Lien | Désamorcé (`hxxps://drshare[.]online/…`) |
| Confirmation au visiteur | Aucune |

La quarantaine fonctionne en production. Le journal Resend n'a pas pu être
consulté ce jour-là, Chrome n'étant plus connecté.

### Valeurs factices des tests

GitGuardian a signalé deux « SMTP credentials » dans le commit `ef704f7`
(`services/smtp-settings.test.ts`, `services/send-email.test.ts`). Faux positif : un
vrai hôte (`smtp.resend.com`), l'identifiant `resend` et une fausse clé au format
des clés Resend (`re_…`). Aucune vraie clé n'a été commitée, il n'y a rien à
révoquer.

Sur demande de Yann, les tests utilisent désormais un relais visiblement factice :
hôte `relais.exemple.test` (domaine réservé aux essais, RFC 2606), identifiant
`utilisateur-relais`, clé `cle-factice`. Le commit `ef704f7` garde les anciennes
valeurs dans l'historique : l'alerte déjà ouverte se classe dans GitGuardian, la
correction évite seulement qu'elle se reproduise.

Vérifications : `pnpm test` 17 fichiers, 253 tests verts. `tsc` 0 erreur, ESLint 0
problème sur les deux fichiers.

## Liste noire des domaines d'adresse

### État des lieux

Question de Yann le 8 décembre : si c'est toujours la même origine, peut-on la
bannir ? Les cinq phishings reçus par le formulaire depuis novembre :

| Date | Domaine de l'adresse | Domaine du lien |
|---|---|---|
| 10 nov. | `probox.my.id` | `partagepro.online` |
| 12 nov. | `probox.my.id` | `unpartage.online` |
| 1er déc. | `probox.my.id` | `je-partage.online` |
| 7 déc. | `lemail.my.id` | `dropshare.online` |
| 8 déc. | `lemail.my.id` | `drshare.online` |

| Élément | Stable d'une vague à l'autre |
|---|---|
| Texte du message | Oui, mot pour mot |
| Domaine de l'adresse | Oui, toujours un sous-domaine de `my.id` (domaines personnels gratuits indonésiens) |
| Chemin du lien | Oui, `/fr/spo/jkd-selfdefense31` |
| Téléphone | Deux numéros en alternance |
| Nom affiché, domaine du lien | Non |

### Décision

Bannir les adresses en `my.id`, domaine et sous-domaines, validé par Yann. Cette
seule règle aurait écarté les cinq messages. Un message banni est jeté sans aucun
envoi, ni au bureau ni en quarantaine, avec le même faux succès que le champ
piège. Une ligne `contact_screening` au verdict `blocked` garde la trace, avec la
seule règle appliquée.

Le risque accepté : un vrai visiteur avec une adresse en `my.id` perdrait son
message sans le savoir. Négligeable pour un club de Muret. Si les robots changent
de fournisseur d'adresse, la quarantaine les écarte encore grâce au lien, et le
nouveau domaine s'ajoute à la liste.

Écarté :

| Option | Pourquoi |
|---|---|
| Bloquer les IP dans le pare-feu Vercel | Les IP ne sont gardées que hachées, par choix, et ces robots en changent. |
| Bloquer le domaine du lien | Il change à chaque vague. |
| Bloquer les deux numéros | Ils peuvent appartenir à de vraies personnes, et le dépôt est public. La règle sur le domaine suffit. |

### Réalisé

| Fichier | Changement |
|---|---|
| `lib/contact-blocklist.ts` | `BLOCKED_EMAIL_DOMAINS` (gelée), `findBlockedEmailDomain` et `toBlockedLog`, fonctions pures. Seul le domaine après le dernier `@` est lu. Une entrée bannit le domaine et ses sous-domaines, jamais `enemy.id` ni `my.id.fr`. |
| `services/send-email.ts` | Ordre : champ piège, validation, liste noire, limitation de débit, tri des liens, envoi. Un message banni ne consomme pas le quota. |
| `services/README.md` | Étape de la liste noire dans le parcours d'un message. |

Tests ajoutés : 13 dans `lib/contact-blocklist.test.ts`, 5 dans
`services/send-email.test.ts` (aucun envoi, faux succès, quota intact, trace sans
donnée saisie, même message en quarantaine depuis une autre adresse). Les trois
tests de comportement nouveau échouaient avant le correctif.

Vérifications : `pnpm test` 18 fichiers, 271 tests verts. `tsc` 0 erreur, ESLint
0 problème sur les fichiers modifiés. `pnpm build` : build de production réussi.

### Mise en production

PR #40 mergée sur `main` le 8 décembre à 8 h 21, sur demande de Yann (commit de
merge `1c34d76`).

| Contrôle | Résultat |
|---|---|
| GitGuardian sur la PR | Passe. Les tests du relais n'ont plus d'identifiant réaliste. |
| Preview de `develop` | Build prêt avant le merge |
| Déploiement de production | Prêt, et c'est lui que sert le domaine canonique |
| `/` et `/contact` en production | 200 |

Pas vérifié : un message réellement banni en production. Aucun envoi de test
n'a été fait : si la règle ne jouait pas, le message partirait au bureau. La prochaine
vague laissera dans les logs Vercel une ligne `contact_screening` au verdict
`blocked`, et rien dans la boîte de quarantaine.

## Reste

| Action | Qui | Où |
|---|---|---|
| Classer l'alerte GitGuardian du commit `ef704f7` en « test credential » | Yann | GitGuardian |
| Supprimer le compte Resend relais | Yann | Resend |
| Supprimer la boîte Gandi vide plutôt que la laisser expirer, puis vérifier que la redirection de l'adresse du club existe toujours, et la recréer sinon | Yann | Gandi |
| Retirer ensuite le repli sur Gandi dans `smtp-settings.ts` et `include:_mailcust.gandi.net` du SPF | Un agent | Code, DNS Gandi |
