import { BILLING_CONFIG, DB_TABLES, STORAGE_KEYS } from '../Core/Config.js';
import {
    getFormattedUSDateTime,
    normalizeDateStringToUS,
    parseMoneyNumber
} from '../Core/DateUtils.js';
import {
    getSupabase,
    guardarReciboEnSupabase,
    refreshClientsCache
} from '../Services/SupabaseService.js';
import { loadClients } from '../Services/StorageService.js';
import { writeLocalClientsCache } from '../Services/SupabaseService.js';

export function isInvoiceArchived(inv) {
    return Boolean(inv && inv.archived === true);
}

export function isInvoicePending(inv) {
    if (!inv || isInvoiceArchived(inv) || inv.docMode === 'inspection') return false;
    return Boolean(
        inv.paymentStatus === 'pending' ||
        inv.isPending === true ||
        String(inv.totalDue || '').toUpperCase().includes('PENDING')
    );
}

export function getInvoiceRemainingBalance(inv) {
    if (!inv || !isInvoicePending(inv)) return 0;
    const total = parseMoneyNumber(inv.totalDue);
    const paid = parseFloat(inv.amountPaid) || 0;
    return Math.max(0, total - paid);
}

export function getInvoiceNumber() {
    let maxNum = 0;
    loadClients().forEach(c => {
        (c.invoices || []).forEach(inv => {
            const num = parseInt(inv.id, 10);
            if (!isNaN(num) && num > maxNum) {
                maxNum = num;
            }
        });
    });
    const stored = parseInt(localStorage.getItem(STORAGE_KEYS.INVOICE_COUNTER), 10);
    if (!isNaN(stored) && stored > maxNum) {
        return stored;
    }
    return Math.max(BILLING_CONFIG.INITIAL_INVOICE_NUMBER, maxNum + 1);
}

export function incrementInvoiceNumber() {
    const currentNumber = getInvoiceNumber();
    const nextNumber = currentNumber + 1;
    localStorage.setItem(STORAGE_KEYS.INVOICE_COUNTER, String(nextNumber));
    return currentNumber;
}

export function formatInvoiceNumber(num) {
    const mode = window.getCurrentDocMode ? window.getCurrentDocMode() : 'invoice';
    return (mode === 'inspection' ? 'INS-' : 'INV-') + String(num).padStart(4, '0');
}

export function formatInvoiceFolio(inv) {
    const prefix = inv && inv.docMode === 'inspection' ? 'INS-' : 'INV-';
    return prefix + String(inv && inv.id ? inv.id : 0).padStart(4, '0');
}

export function updateInvoiceDisplay() {
    const editingId = window.getEditingInvoiceId ? window.getEditingInvoiceId() : null;
    const displayEl = document.getElementById('invoiceNumberDisplay');
    if (editingId === null && displayEl) {
        const currentInvNum = getInvoiceNumber();
        displayEl.textContent = formatInvoiceNumber(currentInvNum);
    }
}

export async function archiveCurrentInvoice() {
    const editingInvoiceId = window.getEditingInvoiceId ? window.getEditingInvoiceId() : null;
    const currentClient = window.getCurrentClient ? window.getCurrentClient() : null;
    if (editingInvoiceId === null || !currentClient) return;

    const confirmArchive = confirm(
        `¿Mandar ${formatInvoiceNumber(editingInvoiceId)} a ARCHIVO?\n\n` +
        `• Ya no sumará dinero ni aparecerá en Deudas o Trabajos por Mes.\n` +
        `• No afectará el número consecutivo de los siguientes recibos.\n` +
        `• Podrás consultarla o restaurarla desde "📦 Archivo" en el menú principal.`
    );
    if (!confirmArchive) return;

    const clients = loadClients();
    const clientIndex = clients.findIndex(c => Number(c.id) === Number(currentClient.id));
    if (clientIndex === -1) return;

    let archivedInvoiceObj = null;
    const updatedInvoices = (clients[clientIndex].invoices || []).map(inv => {
        if (Number(inv.id) === Number(editingInvoiceId)) {
            archivedInvoiceObj = {
                ...inv,
                archived: true,
                archivedAt: getFormattedUSDateTime()
            };
            return archivedInvoiceObj;
        }
        return inv;
    });

    const db = getSupabase();
    if (db) {
        const { error } = await db
            .from(DB_TABLES.CLIENTS)
            .update({ invoices: updatedInvoices })
            .eq('id', currentClient.id);

        if (error) {
            console.error('Error enviando factura a archivo en Supabase:', error);
            alert('Error al enviar la factura a archivo.');
            return;
        }

        if (archivedInvoiceObj) {
            await guardarReciboEnSupabase(archivedInvoiceObj);
        }
    } else {
        clients[clientIndex].invoices = updatedInvoices;
        writeLocalClientsCache(clients);
    }

    await refreshClientsCache();
    alert(`📦 ${formatInvoiceNumber(editingInvoiceId)} enviada a Archivo correctamente.`);

    if (window.setInvoiceSessionState) window.setInvoiceSessionState(null, null, null);
    if (window.resetInvoiceForm) window.resetInvoiceForm();
    if (window.applyDocMode) window.applyDocMode('invoice', 'paid');
    if (window.showScreen) window.showScreen('main-menu');
}

export async function restoreArchivedInvoice() {
    const currentlyViewedInvoice = window.getCurrentlyViewedInvoice ? window.getCurrentlyViewedInvoice() : null;
    const currentClient = window.getCurrentClient ? window.getCurrentClient() : null;
    if (!currentlyViewedInvoice || !currentClient) return;

    if (!confirm(`¿Restaurar ${formatInvoiceFolio(currentlyViewedInvoice)} para que vuelva a estar activa?`)) {
        return;
    }

    const clients = loadClients();
    const clientIndex = clients.findIndex(c => Number(c.id) === Number(currentClient.id));
    if (clientIndex === -1) return;

    let restoredInvoiceObj = null;
    const updatedInvoices = (clients[clientIndex].invoices || []).map(inv => {
        if (Number(inv.id) === Number(currentlyViewedInvoice.id)) {
            const copy = { ...inv };
            delete copy.archived;
            delete copy.archivedAt;
            restoredInvoiceObj = copy;
            return copy;
        }
        return inv;
    });

    const db = getSupabase();
    if (db) {
        const { error } = await db
            .from(DB_TABLES.CLIENTS)
            .update({ invoices: updatedInvoices })
            .eq('id', currentClient.id);

        if (error) {
            console.error('Error restaurando factura en Supabase:', error);
            alert('No se pudo restaurar la factura.');
            return;
        }

        if (restoredInvoiceObj) {
            await guardarReciboEnSupabase(restoredInvoiceObj);
        }
    } else {
        clients[clientIndex].invoices = updatedInvoices;
        writeLocalClientsCache(clients);
    }

    await refreshClientsCache();
    alert(`✅ ${formatInvoiceFolio(currentlyViewedInvoice)} restaurada correctamente.`);
    if (window.showScreen) window.showScreen('archive-screen');
}

let isSaving = false;

export async function saveInvoice(shouldPrint = true) {
    if (isSaving) return;

    const tableBody = document.querySelector('#itemsTable tbody');
    if (!tableBody || tableBody.children.length === 0) {
        alert('Please add at least one item before saving.');
        return;
    }

    const currentDocMode = window.getCurrentDocMode ? window.getCurrentDocMode() : 'invoice';
    const currentPaymentStatus = window.getCurrentPaymentStatus ? window.getCurrentPaymentStatus() : 'paid';
    let currentClient = window.getCurrentClient ? window.getCurrentClient() : null;
    const editingInvoiceId = window.getEditingInvoiceId ? window.getEditingInvoiceId() : null;
    const currentlyViewedInvoice = window.getCurrentlyViewedInvoice ? window.getCurrentlyViewedInvoice() : null;

    if (currentDocMode === 'invoice' && !currentClient) {
        alert('Please select a client from Facturación before saving an invoice.');
        return;
    }

    isSaving = true;
    const btnOnly = document.getElementById('save-only-invoice-btn');
    const btnPrint = document.getElementById('save-invoice-btn');
    if (btnOnly) btnOnly.disabled = true;
    if (btnPrint) btnPrint.disabled = true;

    try {
        const invoiceIdToSave = editingInvoiceId !== null ? editingInvoiceId : getInvoiceNumber();
        const currentDateInput = document.getElementById('currentDateInput');
        const customerNameInput = document.getElementById('customer-name');
        const customerPhoneInput = document.getElementById('customer-phone');
        const customerLicenseInput = document.getElementById('customer-license');
        const carPlateInput = document.getElementById('car-plate');
        const carVinInput = document.getElementById('car-vin');
        const subtotalDisplay = document.getElementById('subtotal');
        const taxDisplay = document.getElementById('tax');
        const totalDisplay = document.getElementById('total');
        const warrantyWarranted = document.getElementById('warranty-warranted');
        const warrantyNotWarranted = document.getElementById('warranty-not-warranted');

        const rawDateVal = currentDateInput ? currentDateInput.value.trim() : '';
        const saveDate = rawDateVal !== '' ? normalizeDateStringToUS(rawDateVal) : getFormattedUSDateTime();
        const clientNameToSave = (customerNameInput ? customerNameInput.value.trim() : '') || (currentClient ? currentClient.name : 'Inspection Client');

        const statusLabelText = currentPaymentStatus === 'pending' ? ' [PENDIENTE / DEBE]' : '';
        const actionText = shouldPrint ? 'saving, printing, and completing' : 'saving';
        if (!confirm(`Confirm ${actionText} ${formatInvoiceNumber(invoiceIdToSave)}${statusLabelText} for ${clientNameToSave}?`)) {
            return;
        }

        const wasArchived = editingInvoiceId !== null && currentlyViewedInvoice && isInvoiceArchived(currentlyViewedInvoice);

        const invoiceData = {
            id: invoiceIdToSave,
            docMode: currentDocMode,
            paymentStatus: currentDocMode === 'invoice' ? currentPaymentStatus : 'paid',
            archived: wasArchived ? true : false,
            date: saveDate,
            customerName: clientNameToSave,
            customerPhone: customerPhoneInput ? customerPhoneInput.value : '',
            customerLicense: customerLicenseInput ? customerLicenseInput.value : '',
            carDetails: {
                year: document.getElementById('car-year').value,
                make: document.getElementById('car-make').value,
                model: document.getElementById('car-model').value,
                mileage: document.getElementById('car-mileage').value,
                plate: carPlateInput ? carPlateInput.value : '',
                vin: carVinInput ? carVinInput.value : ''
            },
            items: [],
            subtotal: currentDocMode === 'invoice' && subtotalDisplay ? subtotalDisplay.textContent : '$0.00',
            tax: currentDocMode === 'invoice' && taxDisplay ? taxDisplay.textContent : '$0.00',
            totalDue: currentDocMode === 'invoice' && totalDisplay ? totalDisplay.textContent : 'INSPECTION',
            warranty: warrantyWarranted && warrantyWarranted.checked ? 'Warranted' :
                (warrantyNotWarranted && warrantyNotWarranted.checked ? 'Not Warranted' : 'Unspecified')
        };

        const formatPriceFn = window.formatPrice || (p => Number(p || 0).toLocaleString('en-US', { style: 'currency', currency: 'USD' }));

        tableBody.querySelectorAll('tr').forEach(row => {
            const costFloat = parseFloat(row.getAttribute('data-total')) || 0;
            const isTaxable = row.getAttribute('data-taxable') === 'true';
            const descCell = row.children[1];
            const editableArea = descCell.querySelector('.editable-desc-area');
            const rawDesc = editableArea
                ? editableArea.innerText.trim()
                : (descCell.getAttribute('data-raw-desc') || descCell.textContent.replace('[TAX]', '').trim());

            invoiceData.items.push({
                description: rawDesc,
                cost: formatPriceFn(costFloat),
                taxable: isTaxable
            });
        });

        let clients = loadClients();
        const db = getSupabase();

        if (!currentClient && currentDocMode === 'inspection' && clientNameToSave && clientNameToSave !== 'Inspection Client') {
            let matched = clients.find(c => c.name.toLowerCase() === clientNameToSave.toLowerCase());
            if (!matched) {
                matched = {
                    id: Date.now(),
                    name: clientNameToSave,
                    phone: (customerPhoneInput && customerPhoneInput.value) || 'N/A',
                    invoices: []
                };
                if (db) {
                    const { data: insData } = await db
                        .from(DB_TABLES.CLIENTS)
                        .insert([{ name: matched.name, phone: matched.phone, invoices: [] }])
                        .select();
                    if (insData && insData[0]) {
                        matched = { ...matched, id: insData[0].id };
                    }
                } else {
                    writeLocalClientsCache([matched, ...clients]);
                }
                await refreshClientsCache();
                clients = loadClients();
            }
            currentClient = matched;
        }

        if (currentClient) {
            const clientIndex = clients.findIndex(c => Number(c.id) === Number(currentClient.id));
            if (clientIndex !== -1) {
                const updatedInvoices = [...(clients[clientIndex].invoices || [])];
                if (editingInvoiceId !== null) {
                    const invoiceIndex = updatedInvoices.findIndex(inv => Number(inv.id) === Number(editingInvoiceId));
                    if (invoiceIndex !== -1) {
                        updatedInvoices[invoiceIndex] = invoiceData;
                    } else {
                        updatedInvoices.unshift(invoiceData);
                    }
                } else {
                    const invExists = updatedInvoices.some(inv => Number(inv.id) === Number(invoiceIdToSave));
                    if (!invExists) {
                        updatedInvoices.unshift(invoiceData);
                    } else {
                        alert('Bloqueo de sistema: Se ha detectado un intento de duplicar el registro.');
                        return;
                    }
                }

                if (db) {
                    const { error: clientUpdateErr } = await db
                        .from(DB_TABLES.CLIENTS)
                        .update({
                            name: clientNameToSave,
                            invoices: updatedInvoices,
                            phone: (customerPhoneInput && customerPhoneInput.value) || clients[clientIndex].phone
                        })
                        .eq('id', currentClient.id);

                    if (clientUpdateErr) {
                        console.error('Error actualizando cliente en Supabase:', clientUpdateErr);
                        alert('Error guardando los datos en la nube.');
                        return;
                    }
                } else {
                    clients[clientIndex] = {
                        ...clients[clientIndex],
                        name: clientNameToSave,
                        invoices: updatedInvoices,
                        phone: (customerPhoneInput && customerPhoneInput.value) || clients[clientIndex].phone
                    };
                    writeLocalClientsCache(clients);
                }
            }
        }

        const cloudResult = await guardarReciboEnSupabase(invoiceData);
        if (!cloudResult.ok) {
            console.warn('No se pudo guardar en Supabase:', cloudResult.error);
        }

        await refreshClientsCache();

        if (shouldPrint && window.printInvoicePrompt) {
            window.printInvoicePrompt();
        }

        if (editingInvoiceId === null) {
            incrementInvoiceNumber();
        }

        alert(`Saved ${formatInvoiceNumber(invoiceIdToSave)} successfully!`);

        if (window.setInvoiceSessionState) window.setInvoiceSessionState(null, null, null);
        if (window.applyDocMode) window.applyDocMode('invoice', 'paid');
        if (window.showScreen) window.showScreen('main-menu');
    } finally {
        isSaving = false;
        if (btnOnly) btnOnly.disabled = false;
        if (btnPrint) btnPrint.disabled = false;
    }
}

export function cancelInvoice() {
    if (confirm('Are you sure you want to cancel? All unsaved data will be lost.')) {
        const currentDocMode = window.getCurrentDocMode ? window.getCurrentDocMode() : 'invoice';
        const wasInspection = currentDocMode === 'inspection';
        if (window.setInvoiceSessionState) window.setInvoiceSessionState(null, null, null);
        if (window.resetInvoiceForm) window.resetInvoiceForm();
        if (window.applyDocMode) window.applyDocMode('invoice', 'paid');
        if (window.showScreen) window.showScreen(wasInspection ? 'main-menu' : 'select-client-invoice');
    }
}

export async function abonarClientInvoice(clientId, invoiceId) {
    const clients = loadClients();
    const clientIndex = clients.findIndex(c => Number(c.id) === Number(clientId));
    if (clientIndex === -1) return;

    const clientObj = clients[clientIndex];
    const targetInv = (clientObj.invoices || []).find(i => Number(i.id) === Number(invoiceId));
    if (!targetInv) return;

    const totalMoney = parseMoneyNumber(targetInv.totalDue);
    const paidSoFar = parseFloat(targetInv.amountPaid) || 0;
    const remaining = Math.max(0, totalMoney - paidSoFar);
    const fmt = window.formatPrice || (p => `$${Number(p || 0).toFixed(2)}`);

    const inputStr = prompt(
        `Factura ${formatInvoiceFolio(targetInv)}\n` +
        `Total: ${fmt(totalMoney)}\n` +
        `Abonado: ${fmt(paidSoFar)}\n` +
        `Saldo pendiente: ${fmt(remaining)}\n\n` +
        `¿Cuánto dinero está abonando el cliente?`
    );

    if (inputStr === null || inputStr.trim() === '') return;

    const abono = parseFloat(inputStr);
    if (isNaN(abono) || abono <= 0) {
        alert('Ingresa un monto válido mayor a 0.');
        return;
    }

    const nowFormatted = getFormattedUSDateTime();
    const newPaid = Math.min(totalMoney, paidSoFar + abono);
    const newRemaining = Math.max(0, totalMoney - newPaid);
    const isFullyPaid = newRemaining <= 0.009;
    const newStatus = isFullyPaid ? 'paid' : 'pending';

    const existingPayments = Array.isArray(targetInv.payments) ? targetInv.payments : [];
    const newPayments = [
        ...existingPayments,
        { amount: abono, date: nowFormatted }
    ];

    let updatedInvoiceObj = null;
    const updatedInvoices = (clientObj.invoices || []).map(inv => {
        if (Number(inv.id) === Number(invoiceId)) {
            updatedInvoiceObj = {
                ...inv,
                amountPaid: Number(newPaid.toFixed(2)),
                payments: newPayments,
                paymentStatus: newStatus,
                isPending: !isFullyPaid,
                paidAt: isFullyPaid ? nowFormatted : (inv.paidAt || null)
            };
            return updatedInvoiceObj;
        }
        return inv;
    });

    const db = getSupabase();
    if (db) {
        const { error } = await db
            .from(DB_TABLES.CLIENTS)
            .update({ invoices: updatedInvoices })
            .eq('id', clientObj.id);

        if (error) {
            console.error('Error registrando abono en Supabase:', error);
            alert('No se pudo guardar el abono en Supabase.');
            return;
        }

        if (updatedInvoiceObj) {
            await guardarReciboEnSupabase(updatedInvoiceObj);
        }
    } else {
        clients[clientIndex].invoices = updatedInvoices;
        writeLocalClientsCache(clients);
    }

    await refreshClientsCache();

    if (isFullyPaid) {
        alert(`✅ ¡Listo! Con este abono la factura ${formatInvoiceFolio(targetInv)} quedó PAGADA (${nowFormatted}).`);
    } else {
        alert(`💵 Abono de ${fmt(abono)} registrado (${nowFormatted}). Nuevo saldo pendiente: ${fmt(newRemaining)}.`);
    }

    const activeDebtsScreen = document.getElementById('debts-screen')?.classList.contains('active');
    const currentClient = window.getCurrentClient ? window.getCurrentClient() : null;
    if (activeDebtsScreen && window.renderDebtsScreen) {
        window.renderDebtsScreen();
    } else if (currentClient && window.showClientHistory) {
        window.showClientHistory(currentClient.id);
    }
}

export async function toggleInvoicePaymentStatus(clientId, invoiceId) {
    const clients = loadClients();
    const clientIndex = clients.findIndex(c => Number(c.id) === Number(clientId));
    if (clientIndex === -1) return;

    const clientObj = clients[clientIndex];
    const targetInv = (clientObj.invoices || []).find(i => Number(i.id) === Number(invoiceId));
    if (!targetInv) return;

    const currentlyPending = isInvoicePending(targetInv);
    const newStatus = currentlyPending ? 'paid' : 'pending';
    const confirmMsg = currentlyPending
        ? `¿Seguro que deseas cambiar la factura ${formatInvoiceFolio(targetInv)} a PAGADA?`
        : `¿Seguro que deseas cambiar la factura ${formatInvoiceFolio(targetInv)} a PENDIENTE / SIN PAGAR?`;

    if (!confirm(confirmMsg)) return;

    const nowFormatted = getFormattedUSDateTime();
    const totalMoney = parseMoneyNumber(targetInv.totalDue);

    let updatedInvoiceObj = null;
    const updatedInvoices = (clientObj.invoices || []).map(inv => {
        if (Number(inv.id) === Number(invoiceId)) {
            updatedInvoiceObj = {
                ...inv,
                paymentStatus: newStatus,
                isPending: newStatus === 'pending',
                amountPaid: newStatus === 'paid' ? totalMoney : (inv.amountPaid || 0),
                paidAt: newStatus === 'paid' ? nowFormatted : null
            };
            return updatedInvoiceObj;
        }
        return inv;
    });

    const db = getSupabase();
    if (db) {
        const { error } = await db
            .from(DB_TABLES.CLIENTS)
            .update({ invoices: updatedInvoices })
            .eq('id', clientObj.id);

        if (error) {
            console.error('Error actualizando estado de pago en Supabase:', error);
            alert('No se pudo actualizar la factura en Supabase.');
            return;
        }

        if (updatedInvoiceObj) {
            await guardarReciboEnSupabase(updatedInvoiceObj);
        }
    } else {
        clients[clientIndex].invoices = updatedInvoices;
        writeLocalClientsCache(clients);
    }

    await refreshClientsCache();

    const currentlyViewedInvoice = window.getCurrentlyViewedInvoice ? window.getCurrentlyViewedInvoice() : null;
    const previousViewerScreen = window.getPreviousViewerScreen ? window.getPreviousViewerScreen() : 'client-history-screen';
    if (currentlyViewedInvoice && Number(currentlyViewedInvoice.id) === Number(invoiceId) && window.viewSavedInvoice) {
        const updatedViewed = {
            ...currentlyViewedInvoice,
            paymentStatus: newStatus,
            isPending: newStatus === 'pending'
        };
        window.viewSavedInvoice(updatedViewed, previousViewerScreen);
    }

    const activeClientHist = document.getElementById('client-history-screen')?.classList.contains('active');
    const activeMonthlyTab = document.getElementById('client-monthly-panel')?.style.display !== 'none';
    const currentClient = window.getCurrentClient ? window.getCurrentClient() : null;
    if (activeClientHist && activeMonthlyTab && currentClient && window.renderClientMonthlyBreakdown) {
        const freshClient = loadClients().find(c => Number(c.id) === Number(currentClient.id)) || currentClient;
        window.renderClientMonthlyBreakdown(freshClient, freshClient.invoices || []);
    }
}

export async function markInvoiceAsPaid(clientId, invoiceId) {
    await toggleInvoicePaymentStatus(clientId, invoiceId);
    const activeDebtsScreen = document.getElementById('debts-screen')?.classList.contains('active');
    const currentClient = window.getCurrentClient ? window.getCurrentClient() : null;
    if (activeDebtsScreen && window.renderDebtsScreen) {
        window.renderDebtsScreen();
    } else if (currentClient && window.showClientHistory) {
        window.showClientHistory(currentClient.id);
    }
}

window.getInvoiceNumber = getInvoiceNumber;
window.formatInvoiceNumber = formatInvoiceNumber;
window.updateInvoiceDisplay = updateInvoiceDisplay;
window.archiveCurrentInvoice = archiveCurrentInvoice;
window.restoreArchivedInvoice = restoreArchivedInvoice;
window.saveInvoice = saveInvoice;
window.cancelInvoice = cancelInvoice;
window.abonarClientInvoice = abonarClientInvoice;
window.toggleInvoicePaymentStatus = toggleInvoicePaymentStatus;
window.markInvoiceAsPaid = markInvoiceAsPaid;