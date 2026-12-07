/**
 * Serveur SMTP du formulaire de contact. Fonction pure : l'environnement est
 * passé en argument, rien n'est lu ni journalisé ici.
 *
 * Deux sources, dans cet ordre :
 * 1. Un relais (Resend en production) : `SMTP_HOST`, `SMTP_USER` et
 *    `SMTP_PASSWORD` ensemble, `SMTP_PORT` facultatif (465 par défaut).
 * 2. La boîte Gandi `SERVER_MAIL` / `SERVER_MAIL_PASSWORD`, l'ancien réglage.
 *
 * Un relais incomplet ne casse pas l'envoi : la boîte Gandi sert en attendant
 * et `missing` nomme les variables absentes, pour que l'appelant le signale.
 * Aucune erreur ne contient de valeur, seulement des noms de variables.
 */

type Env = Readonly<Record<string, string | undefined>>;

export type SmtpSettings = {
    host: string;
    port: number;
    /** TLS dès la connexion (port 465). */
    secure: boolean;
    /** Sur un autre port, STARTTLS obligatoire : jamais d'envoi en clair. */
    requireTLS: boolean;
    auth: { user: string; pass: string };
};

export type SmtpResolution = {
    settings: SmtpSettings;
    /** Variables du relais absentes alors qu'une autre est fournie. */
    missing: string[];
};

const RELAY_KEYS = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASSWORD'] as const;
const GANDI_HOST = 'mail.gandi.net';
const DEFAULT_PORT = 465;

const read = (env: Env, key: string): string => env[key]?.trim() ?? '';

const parsePort = (raw: string): number => {
    if (raw === '') return DEFAULT_PORT;
    const port = Number(raw);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error('SMTP_PORT invalide : un numéro de port est attendu.');
    }
    return port;
};

const withPort = (
    host: string,
    port: number,
    auth: SmtpSettings['auth']
): SmtpSettings => ({
    host,
    port,
    secure: port === 465,
    requireTLS: port !== 465,
    auth,
});

export function resolveSmtpSettings(env: Env): SmtpResolution {
    const relay = Object.fromEntries(RELAY_KEYS.map((key) => [key, read(env, key)]));
    const missing = RELAY_KEYS.filter((key) => relay[key] === '');

    if (missing.length === 0) {
        return {
            settings: withPort(relay.SMTP_HOST, parsePort(read(env, 'SMTP_PORT')), {
                user: relay.SMTP_USER,
                pass: relay.SMTP_PASSWORD,
            }),
            missing: [],
        };
    }

    const user = read(env, 'SERVER_MAIL');
    const pass = read(env, 'SERVER_MAIL_PASSWORD');
    if (!user || !pass) {
        throw new Error(
            'SMTP non configuré : SMTP_HOST, SMTP_USER et SMTP_PASSWORD, ou SERVER_MAIL et SERVER_MAIL_PASSWORD.'
        );
    }

    return {
        settings: withPort(GANDI_HOST, DEFAULT_PORT, { user, pass }),
        // Rien n'est signalé si aucune variable du relais n'est posée.
        missing: missing.length === RELAY_KEYS.length ? [] : [...missing],
    };
}
