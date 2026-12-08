import { describe, expect, it } from 'vitest';
import { resolveSmtpSettings } from './smtp-settings';

const GANDI_ENV = {
    SERVER_MAIL: 'contact@jkd-selfdefense31.fr',
    SERVER_MAIL_PASSWORD: 'mot-de-passe-gandi',
};

// Relais factice. L'hôte est en `.test`, domaine réservé aux essais (RFC 2606) :
// aucun serveur ne lui répond. Ni l'hôte ni la clé ne ressemblent à ceux d'un vrai
// prestataire, pour que les détecteurs de secrets (GitGuardian) ne les prennent pas
// pour des identifiants. Le vrai relais (Resend) est décrit dans services/README.md.
const RELAY_HOST = 'relais.exemple.test';
const RELAY_USER = 'utilisateur-relais';
const RELAY_KEY = 'cle-factice';

const RELAY_ENV = {
    SMTP_HOST: RELAY_HOST,
    SMTP_USER: RELAY_USER,
    SMTP_PASSWORD: RELAY_KEY,
};

describe('resolveSmtpSettings', () => {
    it('garde la boîte Gandi quand aucun relais n’est configuré', () => {
        expect(resolveSmtpSettings(GANDI_ENV)).toEqual({
            settings: {
                host: 'mail.gandi.net',
                port: 465,
                secure: true,
                requireTLS: false,
                auth: { user: 'contact@jkd-selfdefense31.fr', pass: 'mot-de-passe-gandi' },
            },
            missing: [],
        });
    });

    it('passe par le relais quand hôte, identifiant et mot de passe sont fournis', () => {
        expect(resolveSmtpSettings({ ...GANDI_ENV, ...RELAY_ENV })).toEqual({
            settings: {
                host: RELAY_HOST,
                port: 465,
                secure: true,
                requireTLS: false,
                auth: { user: RELAY_USER, pass: RELAY_KEY },
            },
            missing: [],
        });
    });

    it('n’a pas besoin de la boîte Gandi pour utiliser le relais', () => {
        // La boîte Gandi ne sera pas renouvelée : le relais doit suffire.
        const { settings } = resolveSmtpSettings(RELAY_ENV);
        expect(settings.host).toBe(RELAY_HOST);
    });

    it('impose STARTTLS sur un port autre que 465', () => {
        const { settings } = resolveSmtpSettings({ ...RELAY_ENV, SMTP_PORT: '587' });
        expect(settings).toMatchObject({ port: 587, secure: false, requireTLS: true });
    });

    it('retire les espaces et retours à la ligne collés avec les valeurs', () => {
        const { settings } = resolveSmtpSettings({
            SMTP_HOST: ` ${RELAY_HOST}\n`,
            SMTP_USER: `${RELAY_USER} `,
            SMTP_PASSWORD: `${RELAY_KEY}\n`,
            SMTP_PORT: ' 465 ',
        });
        expect(settings).toMatchObject({
            host: RELAY_HOST,
            port: 465,
            auth: { user: RELAY_USER, pass: RELAY_KEY },
        });
    });

    it('signale un relais incomplet et garde Gandi en attendant', () => {
        // Cas de la bascule : hôte et identifiant posés, clé pas encore ajoutée.
        const result = resolveSmtpSettings({
            ...GANDI_ENV,
            SMTP_HOST: RELAY_HOST,
            SMTP_USER: RELAY_USER,
        });
        expect(result.settings.host).toBe('mail.gandi.net');
        expect(result.missing).toEqual(['SMTP_PASSWORD']);
    });

    it('refuse un port qui n’est pas un nombre', () => {
        expect(() => resolveSmtpSettings({ ...RELAY_ENV, SMTP_PORT: 'abc' })).toThrow(
            'SMTP_PORT'
        );
    });

    it('échoue sans exposer de valeur quand rien n’est configuré', () => {
        const run = () => resolveSmtpSettings({ SMTP_HOST: RELAY_HOST, SMTP_PASSWORD: RELAY_KEY });
        expect(run).toThrow(/SERVER_MAIL/);
        expect(run).not.toThrow(RELAY_KEY);
        expect(run).not.toThrow(RELAY_HOST);
    });
});
