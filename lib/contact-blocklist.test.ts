import { describe, expect, it } from 'vitest';
import {
    BLOCKED_EMAIL_DOMAINS,
    findBlockedEmailDomain,
    toBlockedLog,
} from './contact-blocklist';

describe('findBlockedEmailDomain', () => {
    it('bannit les adresses des deux domaines vus dans les vagues de phishing', () => {
        // Forme des adresses reçues du 10 novembre au 8 décembre 2026 : un nom
        // et quatre chiffres, sur un sous-domaine de `my.id`.
        expect(findBlockedEmailDomain('prenom.nom1234@probox.my.id')).toBe('my.id');
        expect(findBlockedEmailDomain('prenom.nom1234@lemail.my.id')).toBe('my.id');
    });

    it('bannit un nouveau sous-domaine de la même entrée', () => {
        expect(findBlockedEmailDomain('a@autre-fournisseur.my.id')).toBe('my.id');
    });

    it('bannit le domaine lui-même', () => {
        expect(findBlockedEmailDomain('a@my.id')).toBe('my.id');
    });

    it('ignore la casse et un point final', () => {
        expect(findBlockedEmailDomain('A@LeMail.MY.ID')).toBe('my.id');
        expect(findBlockedEmailDomain('a@lemail.my.id.')).toBe('my.id');
    });

    it('ne bannit pas un domaine qui finit par les mêmes lettres sans en être un sous-domaine', () => {
        expect(findBlockedEmailDomain('a@enemy.id')).toBeNull();
        expect(findBlockedEmailDomain('a@notmy.id')).toBeNull();
    });

    it('ne bannit pas un domaine qui contient l’entrée ailleurs qu’à la fin', () => {
        expect(findBlockedEmailDomain('a@my.id.fr')).toBeNull();
        expect(findBlockedEmailDomain('a@my.idee.fr')).toBeNull();
    });

    it('ne lit que le domaine, jamais la partie avant le @', () => {
        expect(findBlockedEmailDomain('my.id@exemple.fr')).toBeNull();
    });

    it('laisse passer les adresses ordinaires', () => {
        for (const email of ['jean.dupont@gmail.com', 'j.dupont@orange.fr', 'contact@exemple.fr']) {
            expect(findBlockedEmailDomain(email)).toBeNull();
        }
    });

    it('ne bannit rien sans @', () => {
        expect(findBlockedEmailDomain('my.id')).toBeNull();
    });

    it('accepte une autre liste, pour ajouter un domaine sans toucher au code', () => {
        expect(findBlockedEmailDomain('a@jetable.exemple', ['jetable.exemple'])).toBe(
            'jetable.exemple'
        );
        expect(findBlockedEmailDomain('a@lemail.my.id', ['jetable.exemple'])).toBeNull();
    });
});

describe('BLOCKED_EMAIL_DOMAINS', () => {
    it('ne peut pas être modifiée à l’exécution', () => {
        expect(Object.isFrozen(BLOCKED_EMAIL_DOMAINS)).toBe(true);
    });

    it('ne contient que des domaines en minuscules, sans @ ni point de tête', () => {
        for (const entry of BLOCKED_EMAIL_DOMAINS) {
            expect(entry).toBe(entry.toLowerCase());
            expect(entry).not.toMatch(/^[.@]|@/);
        }
    });
});

describe('toBlockedLog', () => {
    it('ne garde que la règle appliquée, aucune donnée saisie', () => {
        expect(toBlockedLog('my.id')).toEqual({
            event: 'contact_screening',
            verdict: 'blocked',
            reasons: ['email_domain_blocked'],
            blockedDomain: 'my.id',
        });
    });
});
