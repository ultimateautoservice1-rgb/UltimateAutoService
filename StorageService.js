import { STORAGE_KEYS } from '../Core/Config.js';
import { compareAlphaAZ } from '../Core/DateUtils.js';
import { getClientsCache, getNotesCache } from './SupabaseService.js';

export function loadClients() {
    return [...getClientsCache()].sort((a, b) => compareAlphaAZ(a.name, b.name));
}

export function loadNotes() {
    return getNotesCache();
}

export function getClientUsersMap() {
    try {
        const raw = localStorage.getItem(STORAGE_KEYS.CLIENT_USERS);
        const parsed = raw ? JSON.parse(raw) : {};
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (e) {
        return {};
    }
}

export function saveClientUsersMap(mapObj) {
    try {
        localStorage.setItem(STORAGE_KEYS.CLIENT_USERS, JSON.stringify(mapObj || {}));
    } catch (e) {}
}

export function getCalendarEvents() {
    try {
        const raw = localStorage.getItem(STORAGE_KEYS.CALENDAR_EVENTS);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
        return [];
    }
}

export function saveCalendarEvents(events) {
    try {
        localStorage.setItem(STORAGE_KEYS.CALENDAR_EVENTS, JSON.stringify(Array.isArray(events) ? events : []));
    } catch (e) {}
}

export function getShownCalendarAlerts() {
    try {
        const raw = localStorage.getItem(STORAGE_KEYS.CALENDAR_SHOWN_ALERTS);
        const parsed = raw ? JSON.parse(raw) : {};
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (e) {
        return {};
    }
}

export function markCalendarAlertShown(alertKey) {
    const shown = getShownCalendarAlerts();
    shown[alertKey] = true;
    try {
        localStorage.setItem(STORAGE_KEYS.CALENDAR_SHOWN_ALERTS, JSON.stringify(shown));
    } catch (e) {}
}