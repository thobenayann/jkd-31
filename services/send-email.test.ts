import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HONEYPOT_FIELD } from '@/lib/validation/contact';
import { checkContactRateLimit } from './contact-rate-limit';
import { sendEmail } from './send-email';

// Nodemailer est simulé : aucun mail ne part, on inspecte ce qui aurait été envoyé.
const { sendMail, createTransport } = vi.hoisted(() => {
    const sendMail = vi.fn();
    return { sendMail, createTransport: vi.fn(() => ({ sendMail })) };
});
vi.mock('nodemailer', () => ({ default: { createTransport } }));

const REQUEST_HEADERS = new Headers({
    host: 'www.jkd-selfdefense31.fr',
    'x-real-ip': '203.0.113.42',
});
vi.mock('next/headers', () => ({ headers: vi.fn(async () => REQUEST_HEADERS) }));

vi.mock('./contact-rate-limit', () => ({ checkContactRateLimit: vi.fn() }));
const rateLimit = vi.mocked(checkContactRateLimit);

const ADMIN = 'bureau@jkd-selfdefense31.fr';
const ADMIN_CC = 'copie@exemple.fr';
const QUARANTINE = 'quarantaine@exemple.fr';

const valid = {
    firstName: 'Jean',
    lastName: 'Dupont',
    email: 'jean.dupont@exemple.fr',
    phoneNumber: '06 12 34 56 78',
    message: 'Je voudrais faire un cours d’essai.',
    [HONEYPOT_FIELD]: '',
};

type SentMail = {
    to: string;
    cc?: string;
    replyTo?: string;
    subject: string;
    html: string;
};
const sent = () => sendMail.mock.calls.map(([options]) => options as SentMail);

describe('sendEmail (server action du formulaire de contact)', () => {
    beforeEach(() => {
        vi.stubEnv('VERCEL_ENV', 'production');
        vi.stubEnv('SERVER_MAIL', 'contact@jkd-selfdefense31.fr');
        vi.stubEnv('SERVER_MAIL_PASSWORD', 'mot-de-passe-smtp');
        vi.stubEnv('ADMIN_MAIL', ADMIN);
        vi.stubEnv('ADMIN_MAIL_CC', ADMIN_CC);
        vi.stubEnv('QUARANTINE_MAIL', QUARANTINE);
        // Pas de relais par défaut : la boîte Gandi, comme avant la bascule.
        vi.stubEnv('SMTP_HOST', '');
        vi.stubEnv('SMTP_PORT', '');
        vi.stubEnv('SMTP_USER', '');
        vi.stubEnv('SMTP_PASSWORD', '');
        createTransport.mockClear();
        sendMail.mockReset();
        sendMail.mockResolvedValue({ messageId: '<id@gandi>' });
        rateLimit.mockReset();
        rateLimit.mockResolvedValue('ok');
        vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.spyOn(console, 'info').mockImplementation(() => {});
    });

    afterEach(() => {
        vi.unstubAllEnvs();
        vi.restoreAllMocks();
    });

    it('envoie le mail admin puis la confirmation au seul visiteur', async () => {
        await expect(sendEmail(valid)).resolves.toEqual({ status: 'success' });

        const [admin, confirmation] = sent();
        expect(sent()).toHaveLength(2);
        expect(admin.to).toBe(ADMIN);
        expect(admin.cc).toBe(ADMIN_CC);
        expect(admin.replyTo).toBe(valid.email);
        expect(confirmation.to).toBe(valid.email);
    });

    it('envoie les valeurs normalisées', async () => {
        await sendEmail({ ...valid, email: '  jean.dupont@exemple.fr  ' });
        expect(sent()[1].to).toBe('jean.dupont@exemple.fr');
    });

    it('refuse une liste d’adresses sans rien envoyer (relais de spam)', async () => {
        const result = await sendEmail({
            ...valid,
            email: 'victime1@exemple.fr, victime2@exemple.org',
        });

        expect(result).toEqual({
            status: 'invalid',
            fieldErrors: { email: "Format d'email invalide." },
        });
        expect(sendMail).not.toHaveBeenCalled();
        expect(rateLimit).not.toHaveBeenCalled();
    });

    it('refuse un champ inattendu sans rien envoyer', async () => {
        const result = await sendEmail({ ...valid, bcc: 'victime@exemple.fr' });
        expect(result.status).toBe('invalid');
        expect(sendMail).not.toHaveBeenCalled();
    });

    it('refuse un payload qui n’est pas un objet', async () => {
        await expect(sendEmail('jean.dupont@exemple.fr')).resolves.toEqual({
            status: 'invalid',
            fieldErrors: {},
        });
        expect(sendMail).not.toHaveBeenCalled();
    });

    it('fait croire au succès quand le honeypot est rempli, sans rien envoyer', async () => {
        const result = await sendEmail({ ...valid, [HONEYPOT_FIELD]: 'x' });
        expect(result).toEqual({ status: 'success' });
        expect(sendMail).not.toHaveBeenCalled();
        expect(rateLimit).not.toHaveBeenCalled();
    });

    it('n’envoie rien quand l’expéditeur dépasse la limite', async () => {
        rateLimit.mockResolvedValue('sender_limited');
        await expect(sendEmail(valid)).resolves.toEqual({
            status: 'rate_limited',
        });
        expect(rateLimit).toHaveBeenCalledWith(REQUEST_HEADERS, valid.email);
        expect(sendMail).not.toHaveBeenCalled();
    });

    it('prévient le bureau mais épargne un destinataire saturé', async () => {
        // Un tiers qui sature l'adresse de quelqu'un ne doit pas l'empêcher
        // de joindre le club : seule la confirmation saute.
        rateLimit.mockResolvedValue('recipient_limited');
        await expect(sendEmail(valid)).resolves.toEqual({ status: 'success' });
        expect(sent().map((mail) => mail.to)).toEqual([ADMIN]);
    });

    it('renvoie une erreur générique quand le SMTP échoue, sans en exposer le détail', async () => {
        sendMail.mockRejectedValue(
            new Error('Invalid login: 535 5.7.8 Authentication failed')
        );

        const result = await sendEmail(valid);

        expect(result).toEqual({ status: 'error' });
        expect(JSON.stringify(result)).not.toMatch(/535|Authentication/);
        expect(console.error).toHaveBeenCalled();
    });

    it('n’expose pas une configuration SMTP manquante', async () => {
        vi.stubEnv('SERVER_MAIL_PASSWORD', '');
        const result = await sendEmail(valid);
        expect(result).toEqual({ status: 'error' });
        expect(JSON.stringify(result)).not.toContain('SERVER_MAIL');
    });

    it('reste un succès si seule la confirmation échoue', async () => {
        sendMail
            .mockResolvedValueOnce({ messageId: '<admin@gandi>' })
            .mockRejectedValueOnce(new Error('550 mailbox unavailable'));

        await expect(sendEmail(valid)).resolves.toEqual({ status: 'success' });
    });

    it('échappe le HTML saisi dans le message', async () => {
        await sendEmail({
            ...valid,
            message: '<script>alert(1)</script><img src=x onerror=alert(2)>',
        });

        const adminHtml = sent()[0].html;
        expect(adminHtml).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
        expect(adminHtml).not.toContain('<script>');
        expect(adminHtml).not.toContain('<img src=x');
    });

    describe('tri des liens (campagne de phishing de novembre 2026)', () => {
        const PHISHING = {
            ...valid,
            message:
                'Bonjour, nous organisons un stage régional. Le dossier est ici : https://partagepro.online/fr/b2b/jkd31',
        };

        it('un message propre garde son objet, son Reply-To et sa confirmation', async () => {
            await expect(sendEmail(valid)).resolves.toEqual({ status: 'success' });

            const [admin, confirmation] = sent();
            expect(admin.subject).toBe(
                'Nouveau message provenant du site jkd-selfdefense31.fr'
            );
            expect(admin.replyTo).toBe(valid.email);
            expect(admin.html).not.toContain('À VÉRIFIER');
            expect(admin.html).not.toContain('Message à vérifier');
            expect(confirmation.to).toBe(valid.email);
        });

        it('un message avec un lien inconnu part en quarantaine, signalé et sans lien', async () => {
            await expect(sendEmail(PHISHING)).resolves.toEqual({ status: 'success' });

            const [admin] = sent();
            expect(sent()).toHaveLength(1);
            expect(admin.to).toBe(QUARANTINE);
            expect(admin.cc).toBeUndefined();
            expect(admin.subject).toBe(
                '[À VÉRIFIER] Message signalé sur le site jkd-selfdefense31.fr'
            );
            expect(admin.replyTo).toBeUndefined();
            expect(admin.html).toContain('Message à vérifier avant toute action');
            expect(admin.html).toContain('hxxps://partagepro[.]online/fr/b2b/jkd31');
            expect(admin.html).not.toContain('partagepro.online');
            // L'adresse du demandeur reste lisible, mais n'est plus un lien.
            expect(admin.html).toContain(valid.email);
            expect(admin.html).not.toContain(`mailto:${valid.email}`);
        });

        it('ne répond pas « suspect » au visiteur, pour ne rien lui apprendre', async () => {
            const result = await sendEmail(PHISHING);
            expect(JSON.stringify(result)).not.toMatch(/suspect|vérifier/i);
        });

        it('un lien vers le site reste lisible et ne rend pas le message suspect', async () => {
            const message =
                'J’ai vu les tarifs sur https://www.jkd-selfdefense31.fr/tarifs, la licence est-elle comprise ?';
            await sendEmail({ ...valid, message });

            const [admin] = sent();
            expect(sent()).toHaveLength(2);
            expect(admin.subject).not.toContain('À VÉRIFIER');
            expect(admin.html).toContain('https://www.jkd-selfdefense31.fr/tarifs');
        });

        it('un lien caché par un caractère invisible est repéré quand même', async () => {
            await sendEmail({
                ...valid,
                message: 'Le dossier : partagepro­.online/fr',
            });
            expect(sent()).toHaveLength(1);
            expect(sent()[0].subject).toMatch(/^\[À VÉRIFIER\] /);
            expect(sent()[0].html).toContain('partagepro[.]online/fr');
        });

        it('un domaine caché derrière un lien vers le site est signalé et désamorcé', async () => {
            await sendEmail({
                ...valid,
                message: "Voir https://www.jkd-selfdefense31.fr/x'www.partagepro.online/fr",
            });
            const [admin] = sent();
            expect(sent()).toHaveLength(1);
            expect(admin.subject).toMatch(/^\[À VÉRIFIER\] /);
            expect(admin.html).toContain('www[.]partagepro[.]online/fr');
            expect(admin.html).not.toContain('partagepro.online');
        });

        it('trace le verdict sans aucune donnée personnelle', async () => {
            await sendEmail(PHISHING);

            expect(console.warn).toHaveBeenCalledTimes(1);
            const [line] = vi.mocked(console.warn).mock.calls[0];
            expect(JSON.parse(line as string)).toEqual({
                event: 'contact_screening',
                verdict: 'suspect',
                reasons: ['link_not_allowed'],
                linkHosts: ['partagepro.online'],
            });
            for (const value of [valid.email, valid.firstName, valid.lastName, valid.phoneNumber]) {
                expect(line).not.toContain(value);
            }
        });

        it('trace aussi les messages propres, au niveau info', async () => {
            await sendEmail(valid);
            const [line] = vi.mocked(console.info).mock.calls[0];
            expect(JSON.parse(line as string)).toMatchObject({ verdict: 'clean' });
        });
    });

    describe('quarantaine des messages suspects (campagne de décembre 2026)', () => {
        // Les trois formes de message signalé vues en production entre le
        // 25 novembre et le 7 décembre 2026 : phishing, démarchage, et une
        // vraie association qui renvoie vers son site.
        const SUSPECTS = [
            {
                ...valid,
                message:
                    'Pourriez-vous préciser le tarif annuel, détaillé sur cette page : https://dropshare.online/fr/spo/jkd-selfdefense31',
            },
            {
                ...valid,
                message: 'Pour demander vos devis : https://caisse-tpe.fr/demande-de-devis/',
            },
            {
                ...valid,
                message: 'Pour rejoindre notre réseau de partenaires : https://association.exemple/partenaire/',
            },
        ];

        it('aucun message suspect n’arrive au bureau, ni en destinataire ni en copie', async () => {
            for (const suspect of SUSPECTS) {
                sendMail.mockClear();
                await expect(sendEmail(suspect)).resolves.toEqual({ status: 'success' });

                expect(sent()).toHaveLength(1);
                expect(sent()[0].to).toBe(QUARANTINE);
                expect(sent()[0].cc).toBeUndefined();
                for (const mail of sent()) {
                    expect([mail.to, mail.cc]).not.toContain(ADMIN);
                    expect([mail.to, mail.cc]).not.toContain(ADMIN_CC);
                }
            }
        });

        it('dit au lecteur que le message n’a pas été transmis au bureau', async () => {
            await sendEmail(SUSPECTS[0]);
            const { html } = sent()[0];
            expect(html).toContain('mis en quarantaine');
            expect(html).toContain('pas été transmis au bureau');
        });

        it('retient un message suspect sans adresse de quarantaine, sans rien envoyer', async () => {
            vi.stubEnv('QUARANTINE_MAIL', '');

            const result = await sendEmail(SUSPECTS[0]);

            // Même réponse au visiteur, mais rien ne part, surtout pas au bureau.
            expect(result).toEqual({ status: 'success' });
            expect(sendMail).not.toHaveBeenCalled();
            expect(console.error).toHaveBeenCalledTimes(1);
            const [line] = vi.mocked(console.error).mock.calls[0];
            expect(line).toContain('QUARANTINE_MAIL');
            for (const value of [valid.email, valid.firstName, valid.lastName, valid.phoneNumber]) {
                expect(line).not.toContain(value);
            }
        });

        it('un message propre ne passe jamais par la quarantaine', async () => {
            await sendEmail(valid);
            for (const mail of sent()) {
                expect([mail.to, mail.cc]).not.toContain(QUARANTINE);
            }
        });

        it('hors production, la quarantaine est l’adresse de test', async () => {
            vi.stubEnv('VERCEL_ENV', 'preview');
            vi.stubEnv('DEV_TEST_EMAIL', 'test@exemple.fr');
            vi.stubEnv('DEV_TEST_EMAIL_CC', 'test-copie@exemple.fr');

            await sendEmail(SUSPECTS[0]);

            expect(sent()).toHaveLength(1);
            expect(sent()[0].to).toBe('test@exemple.fr');
            expect(sent()[0].cc).toBeUndefined();
        });
    });

    describe('liste noire (cinq vagues de phishing depuis `my.id`, nov.-déc. 2026)', () => {
        // Forme exacte des messages reçus : même texte à chaque vague, seuls le
        // nom, l'adresse et le domaine du lien changent.
        const BANNED = {
            ...valid,
            firstName: 'Prenom',
            lastName: 'Nom',
            email: 'prenom.nom1234@lemail.my.id',
            message:
                'Pourriez-vous préciser le tarif annuel et les modalités d’un cours d’essai, détaillés sur cette page : https://drshare.online/fr/spo/jkd-selfdefense31',
        };

        it('n’envoie rien, ni au bureau ni en quarantaine', async () => {
            await sendEmail(BANNED);
            expect(sendMail).not.toHaveBeenCalled();
        });

        it('répond comme un envoi réussi, pour ne rien apprendre au robot', async () => {
            await expect(sendEmail(BANNED)).resolves.toEqual({ status: 'success' });
        });

        it('ne consomme pas le quota de la limitation de débit', async () => {
            await sendEmail(BANNED);
            expect(rateLimit).not.toHaveBeenCalled();
        });

        it('laisse une trace sans aucune donnée saisie', async () => {
            await sendEmail(BANNED);

            const lines = vi.mocked(console.warn).mock.calls.map(([line]) => String(line));
            const trace = lines.find((line) => line.includes('"verdict":"blocked"'));
            expect(trace).toBeDefined();
            expect(JSON.parse(trace!)).toEqual({
                event: 'contact_screening',
                verdict: 'blocked',
                reasons: ['email_domain_blocked'],
                blockedDomain: 'my.id',
            });

            const logged = [
                ...lines,
                ...vi.mocked(console.info).mock.calls.map(([line]) => String(line)),
                ...vi.mocked(console.error).mock.calls.map(([line]) => String(line)),
            ].join('\n');
            for (const value of ['prenom.nom1234', 'lemail', 'Prenom', 'drshare']) {
                expect(logged).not.toContain(value);
            }
        });

        it('laisse le même message partir en quarantaine depuis une autre adresse', async () => {
            // Le jour où ils changent de fournisseur d'adresse, le lien suffit
            // encore à les écarter du bureau.
            await sendEmail({ ...BANNED, email: 'prenom.nom1234@exemple.fr' });
            expect(sent()).toHaveLength(1);
            expect(sent()[0].to).toBe(QUARANTINE);
        });
    });

    describe('serveur d’envoi (bascule de Gandi vers Resend, décembre 2026)', () => {
        // Relais factice, mêmes raisons que dans smtp-settings.test.ts : hôte en
        // `.test` et clé sans le format d'un vrai prestataire.
        const RELAY_HOST = 'relais.exemple.test';
        const RELAY_USER = 'utilisateur-relais';
        const RELAY_KEY = 'cle-factice';

        it('passe par le relais SMTP quand il est configuré', async () => {
            vi.stubEnv('SMTP_HOST', RELAY_HOST);
            vi.stubEnv('SMTP_USER', RELAY_USER);
            vi.stubEnv('SMTP_PASSWORD', RELAY_KEY);

            await expect(sendEmail(valid)).resolves.toEqual({ status: 'success' });

            expect(createTransport).toHaveBeenCalledWith(
                expect.objectContaining({
                    host: RELAY_HOST,
                    port: 465,
                    secure: true,
                    auth: { user: RELAY_USER, pass: RELAY_KEY },
                })
            );
            // L'expéditeur reste l'adresse du club.
            expect(sendMail.mock.calls[0][0].from).toContain('<contact@jkd-selfdefense31.fr>');
        });

        it('garde la boîte Gandi sans relais', async () => {
            await sendEmail(valid);
            expect(createTransport).toHaveBeenCalledWith(
                expect.objectContaining({ host: 'mail.gandi.net' })
            );
        });

        it('signale un relais incomplet sans en exposer les valeurs, et envoie quand même', async () => {
            vi.stubEnv('SMTP_HOST', RELAY_HOST);
            vi.stubEnv('SMTP_USER', RELAY_USER);

            await expect(sendEmail(valid)).resolves.toEqual({ status: 'success' });

            expect(createTransport).toHaveBeenCalledWith(
                expect.objectContaining({ host: 'mail.gandi.net' })
            );
            const warnings = vi.mocked(console.warn).mock.calls.map(([line]) => String(line));
            expect(warnings.some((line) => line.includes('SMTP_PASSWORD'))).toBe(true);
            const logged = warnings.join('\n');
            for (const value of [RELAY_HOST, RELAY_USER, 'mot-de-passe-smtp']) {
                expect(logged).not.toContain(value);
            }
        });
    });

    describe('domaine du site dans les mails', () => {
        it('ne renvoie que vers le domaine de l’association', async () => {
            await sendEmail(valid);

            for (const mail of sent()) {
                // `jkd-self-defense-31.fr`, avec tirets, n'appartient pas à l'association.
                expect(mail.html).not.toContain('jkd-self-defense-31');
                expect(mail.subject).not.toContain('jkd-self-defense-31');
                expect(mail.html).toContain('href="https://www.jkd-selfdefense31.fr"');
            }
        });
    });
});
