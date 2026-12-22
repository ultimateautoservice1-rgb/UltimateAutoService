import { STORAGE_KEYS } from './Config.js';

export function compareAlphaAZ(a, b) {
    return String(a || '').trim().localeCompare(String(b || '').trim(), 'es', { sensitivity: 'base' });
}

export function getLocalDateInputString(dt = new Date()) {
    const yyyy = dt.getFullYear();
    const mm = String(dt.getMonth() + 1).padStart(2, '0');
    const dd = String(dt.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
}

export function getFormattedUSDateTime(dateObj = new Date()) {
    const dt = dateObj instanceof Date && !isNaN(dateObj.getTime()) ? dateObj : new Date();
    const mm = String(dt.getMonth() + 1).padStart(2, '0');
    const dd = String(dt.getDate()).padStart(2, '0');
    const yyyy = dt.getFullYear();

    let hours = dt.getHours();
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12;
    if (hours === 0) hours = 12;
    const hhStr = String(hours).padStart(2, '0');
    const minStr = String(dt.getMinutes()).padStart(2, '0');
    const secStr = String(dt.getSeconds()).padStart(2, '0');

    return `${mm}/${dd}/${yyyy}, ${hhStr}:${minStr}:${secStr} ${ampm}`;
}

export function normalizeDateStringToUS(rawStr) {
    if (!rawStr || !String(rawStr).trim()) {
        return getFormattedUSDateTime();
    }
    const str = String(rawStr).trim();
    const partsSplit = str.split(',');
    const datePart = partsSplit[0].trim();
    const timePart = partsSplit.slice(1).join(',').trim();

    const slashMatch = datePart.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
    if (slashMatch) {
        let p1 = parseInt(slashMatch[1], 10);
        let p2 = parseInt(slashMatch[2], 10);
        let year = parseInt(slashMatch[3], 10);
        if (year < 100) year += 2000;

        let month = p1;
        let day = p2;

        if (p1 > 12 && p2 <= 12) {
            month = p2;
            day = p1;
        }

        const mm = String(Math.min(Math.max(month, 1), 12)).padStart(2, '0');
        const dd = String(Math.min(Math.max(day, 1), 31)).padStart(2, '0');
        const formattedDate = `${mm}/${dd}/${year}`;
        return timePart ? `${formattedDate}, ${timePart}` : formattedDate;
    }

    const parsed = new Date(str);
    if (!isNaN(parsed.getTime())) {
        if (!timePart && !str.includes(':')) {
            const mm = String(parsed.getMonth() + 1).padStart(2, '0');
            const dd = String(parsed.getDate()).padStart(2, '0');
            return `${mm}/${dd}/${parsed.getFullYear()}`;
        }
        return getFormattedUSDateTime(parsed);
    }

    return str;
}

export function parseDateOnlyLocal(yyyyMmDd) {
    if (!yyyyMmDd || !/^\d{4}-\d{2}-\d{2}$/.test(yyyyMmDd)) return null;
    const [y, m, d] = yyyyMmDd.split('-').map(Number);
    return new Date(y, m - 1, d, 0, 0, 0, 0);
}

export function parseInvoiceDateObj(dateStr) {
    if (!dateStr) return null;
    const normalized = normalizeDateStringToUS(dateStr);
    const parts = String(normalized).split(',')[0].trim().split('/');
    if (parts.length === 3) {
        const m = parseInt(parts[0], 10) - 1;
        const d = parseInt(parts[1], 10);
        const y = parseInt(parts[2], 10);
        const fallback = new Date(y, m, d);
        if (!isNaN(fallback.getTime())) return fallback;
    }
    const parsed = new Date(normalized);
    if (!isNaN(parsed.getTime())) return parsed;
    return null;
}

export function getMonthKeyAndLabel(dateStr) {
    const dt = parseInvoiceDateObj(dateStr);
    if (!dt) {
        return { key: '0000-00', sortVal: 0, label: 'Fecha sin especificar' };
    }
    const year = dt.getFullYear();
    const monthIndex = dt.getMonth();
    const monthNames = [
        'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
        'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
    ];
    const key = `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
    const sortVal = year * 100 + (monthIndex + 1);
    return {
        key,
        sortVal,
        label: `${monthNames[monthIndex]} ${year}`
    };
}

export function parseMoneyNumber(val) {
    if (!val) return 0;
    const num = parseFloat(String(val).replace(/[^0-9.-]+/g, ''));
    return isNaN(num) ? 0 : num;
}

export function formatPrice(price) {
    return Number(price || 0).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}

export function escapeHtml(text) {
    if (!text) return '';
    return String(text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

export function readStorageJSON(key, fallback) {
    try {
        const raw = localStorage.getItem(key || STORAGE_KEYS.CLIENTS_CACHE);
        return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
        return fallback;
    }
}