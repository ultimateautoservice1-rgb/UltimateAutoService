import { AUTH_CONFIG, DB_TABLES, STORAGE_KEYS } from '../Core/Config.js';
import { compareAlphaAZ, escapeHtml, getFormattedUSDateTime } from '../Core/DateUtils.js';
import { getSupabase } from '../Services/SupabaseService.js';

export async function getPersonalDebtsSafe() {
    let localArr = [];
    try {
        const raw = localStorage.getItem(STORAGE_KEYS.PERSONAL_DEBTS);
        localArr = raw ? JSON.parse(raw) : [];
        if (!Array.isArray(localArr)) localArr = [];
    } catch (e) {
        localArr = [];
    }

    const db = getSupabase();
    if (db) {
        try {
            const { data, error } = await db
                .from(DB_TABLES.NOTES)
                .select('*')
                .eq('id', AUTH_CONFIG.PERSONAL_ID)
                .single();

            if (!error && data && data.text) {
                const parsed = JSON.parse(data.text);
                if (Array.isArray(parsed)) {
                    window.cachedPersonalDebts = parsed;
                    localStorage.setItem(STORAGE_KEYS.PERSONAL_DEBTS, JSON.stringify(parsed));
                    return parsed;
                }
            }
        } catch (err) {
            console.warn('Error leyendo registro personal en Supabase:', err);
        }
    }

    window.cachedPersonalDebts = localArr;
    return localArr;
}

export async function savePersonalDebtsSafe(list) {
    window.cachedPersonalDebts = list;
    try {
        localStorage.setItem(STORAGE_KEYS.PERSONAL_DEBTS, JSON.stringify(list));
    } catch (e) {}

    const db = getSupabase();
    if (db) {
        const { error } = await db
            .from(DB_TABLES.NOTES)
            .upsert([{
                id: AUTH_CONFIG.PERSONAL_ID,
                title: 'personal',
                text: JSON.stringify(list),
                done: false
            }]);
        if (error) {
            console.warn('Error guardando deudas personales en Supabase:', error.message);
        }
    }
}

export async function accessAuditSystem() {
    const ok = confirm(
        'AVISO DE BASE DE DATOS:\n' +
        'Esta sección puede alterar o borrar información de la base de datos.\n\n' +
        '¿Deseas continuar?'
    );
    if (!ok) return;

    const clave = prompt('Ingresa la clave:');
    if (clave !== AUTH_CONFIG.AUDIT_PASS) {
        alert('Clave incorrecta.');
        return;
    }

    await renderPersonalDebtsList();
    if (typeof window.showScreen === 'function') {
        window.showScreen('personal-debts-screen');
    }
}

export async function addPersonalDebt() {
    const titleEl = document.getElementById('pdebt-title');
    const amountEl = document.getElementById('pdebt-amount');
    const textEl = document.getElementById('pdebt-text');

    const title = titleEl ? titleEl.value.trim() : '';
    const amount = amountEl ? (parseFloat(amountEl.value) || 0) : 0;
    const text = textEl ? textEl.value.trim() : '';

    if (!title) {
        alert('Escribe un concepto o nombre.');
        return;
    }

    const currentList = await getPersonalDebtsSafe();
    const updated = [{
        id: Date.now(),
        title,
        amount,
        text,
        date: getFormattedUSDateTime(),
        paid: false
    }, ...currentList];

    await savePersonalDebtsSafe(updated);
    if (titleEl) titleEl.value = '';
    if (amountEl) amountEl.value = '';
    if (textEl) textEl.value = '';
    await renderPersonalDebtsList();
}

export async function abonarPersonalDebt(id) {
    const list = await getPersonalDebtsSafe();
    const target = list.find(item => Number(item.id) === Number(id));
    if (!target) return;

    const currentAmt = parseFloat(target.amount) || 0;
    const inputStr = prompt(`Deuda actual: $${currentAmt.toFixed(2)}\n¿Cuánto deseas abonar?`);
    if (inputStr === null || inputStr.trim() === '') return;

    const abono = parseFloat(inputStr);
    if (isNaN(abono) || abono <= 0) {
        alert('Ingresa un monto válido mayor a 0.');
        return;
    }

    const nuevoMonto = Math.max(0, currentAmt - abono);
    const marcadoPagado = nuevoMonto === 0;
    const notaAbono = `[Abono: $${abono.toFixed(2)} el ${getFormattedUSDateTime().split(',')[0]}]`;
    const nuevoTexto = target.text ? `${target.text}\n${notaAbono}` : notaAbono;

    const updated = list.map(item =>
        Number(item.id) === Number(id)
            ? { ...item, amount: nuevoMonto, paid: marcadoPagado, text: nuevoTexto }
            : item
    );

    await savePersonalDebtsSafe(updated);
    await renderPersonalDebtsList();
}

export async function togglePersonalDebtPaid(id) {
    const list = await getPersonalDebtsSafe();
    const updated = list.map(item =>
        Number(item.id) === Number(id) ? { ...item, paid: !item.paid } : item
    );
    await savePersonalDebtsSafe(updated);
    await renderPersonalDebtsList();
}

export async function deletePersonalDebt(id) {
    if (!confirm('¿Borrar este registro?')) return;
    const list = await getPersonalDebtsSafe();
    const updated = list.filter(item => Number(item.id) !== Number(id));
    await savePersonalDebtsSafe(updated);
    await renderPersonalDebtsList();
}

export async function renderPersonalDebtsList() {
    const listEl = document.getElementById('personal-debts-list');
    const totalEl = document.getElementById('personal-debts-total');
    if (!listEl) return;

    const list = await getPersonalDebtsSafe();
    let totalGlobal = 0;
    const personMap = {};

    list.forEach(item => {
        const personName = (item.title || 'Varios').trim();
        const amt = parseFloat(item.amount) || 0;

        if (!item.paid) totalGlobal += amt;

        if (!personMap[personName]) {
            personMap[personName] = {
                name: personName,
                totalPending: 0,
                items: []
            };
        }

        if (!item.paid) personMap[personName].totalPending += amt;
        personMap[personName].items.push(item);
    });

    if (totalEl) {
        totalEl.textContent = 'Total pendiente: $' + totalGlobal.toFixed(2);
    }

    const persons = Object.values(personMap).sort((a, b) => compareAlphaAZ(a.name, b.name));
    if (persons.length === 0) {
        listEl.innerHTML = "<p style='color:#777; text-align:center;'>No hay registros guardados.</p>";
        return;
    }

    listEl.innerHTML = persons.map(group => {
        const itemsHtml = group.items.map(item => `
            <div style="border-top:1px dashed #eee; padding-top:6px; margin-top:6px; font-size:12px;">
                <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
                    <span style="color:${item.paid ? '#28a745' : '#dc3545'}; font-weight:bold;">
                        $${(parseFloat(item.amount) || 0).toFixed(2)} ${item.paid ? '(Pagado)' : '(Pendiente)'}
                    </span>
                    <div style="display:flex; gap:5px; flex-wrap:wrap;">
                        ${!item.paid ? `<button type="button" onclick="abonarPersonalDebt(${item.id})" style="background:#007bff; color:#fff; border:none; padding:3px 8px; border-radius:4px; font-size:11px; font-weight:bold; cursor:pointer;">Abonar</button>` : ''}
                        <button type="button" onclick="togglePersonalDebtPaid(${item.id})" style="background:${item.paid ? '#6c757d' : '#28a745'}; color:#fff; border:none; padding:3px 8px; border-radius:4px; font-size:11px; font-weight:bold; cursor:pointer;">${item.paid ? 'Pendiente' : 'Pagado'}</button>
                        <button type="button" onclick="deletePersonalDebt(${item.id})" style="background:#dc3545; color:#fff; border:none; padding:3px 8px; border-radius:4px; font-size:11px; font-weight:bold; cursor:pointer;">Borrar</button>
                    </div>
                </div>
                ${item.text ? `<div style="margin-top:4px; color:#333; white-space:pre-line;">${escapeHtml(item.text)}</div>` : ''}
                <div style="font-size:10px; color:#888; margin-top:2px;">${escapeHtml(item.date || '')}</div>
            </div>
        `).join('');

        return `
            <div style="border:1px solid #ddd; border-radius:8px; padding:12px; margin-bottom:12px; background:#fff;">
                <div style="display:flex; justify-content:space-between; align-items:center;">
                    <strong style="font-size:15px; color:#222;">${escapeHtml(group.name)}</strong>
                    <span style="font-weight:bold; font-size:14px; color:${group.totalPending > 0 ? '#dc3545' : '#28a745'};">
                        Total pendiente: $${group.totalPending.toFixed(2)}
                    </span>
                </div>
                ${itemsHtml}
            </div>
        `;
    }).join('');
}

window.accessAuditSystem = accessAuditSystem;
window.addPersonalDebt = addPersonalDebt;
window.abonarPersonalDebt = abonarPersonalDebt;
window.togglePersonalDebtPaid = togglePersonalDebtPaid;
window.deletePersonalDebt = deletePersonalDebt;
window.renderPersonalDebtsList = renderPersonalDebtsList;