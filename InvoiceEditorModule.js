import { BILLING_CONFIG } from '../Core/Config.js';
import {
    compareAlphaAZ,
    escapeHtml,
    formatPrice,
    getFormattedUSDateTime,
    normalizeDateStringToUS
} from '../Core/DateUtils.js';
import { loadClients } from '../Services/StorageService.js';
import {
    formatInvoiceFolio,
    formatInvoiceNumber,
    getInvoiceNumber,
    isInvoiceArchived,
    isInvoicePending,
    toggleInvoicePaymentStatus
} from './InvoicesModule.js';

let currentClient = null;
let editingInvoiceId = null;
let currentlyViewedInvoice = null;
let previousViewerScreen = 'client-history-screen';
let currentDocMode = 'invoice'; // 'invoice', 'inspection', o 'pending'
let currentPaymentStatus = 'paid'; // 'paid' o 'pending'
let currentClientVehiclesMap = {};
let itemCounter = 0;

export function getCurrentClient() {
    return currentClient;
}

export function getEditingInvoiceId() {
    return editingInvoiceId;
}

export function getCurrentlyViewedInvoice() {
    return currentlyViewedInvoice;
}

export function getPreviousViewerScreen() {
    return previousViewerScreen;
}

export function getCurrentDocMode() {
    return currentDocMode;
}

export function getCurrentPaymentStatus() {
    return currentPaymentStatus;
}

export function setInvoiceSessionState(clientVal, editingIdVal, viewedInvoiceVal) {
    currentClient = clientVal;
    editingInvoiceId = editingIdVal;
    currentlyViewedInvoice = viewedInvoiceVal;
}

export function toggleCurrentPaymentStatusInteractive() {
    if (currentDocMode === 'inspection') return;

    if (currentPaymentStatus === 'paid') {
        const confirmChange = confirm('¿Estás seguro de cambiar el estado de esta factura a PENDIENTE (SIN PAGAR)?');
        if (confirmChange) {
            currentPaymentStatus = 'pending';
            updatePaymentStatusBanner();
        }
    } else {
        const confirmChange = confirm('¿Estás seguro de cambiar el estado de esta factura a PAGADA?');
        if (confirmChange) {
            currentPaymentStatus = 'paid';
            updatePaymentStatusBanner();
        }
    }
}

export function updatePaymentStatusBanner() {
    const banner = document.getElementById('payment-status-banner');
    if (!banner) return;

    if (currentDocMode === 'inspection') {
        banner.style.display = 'none';
        return;
    }

    banner.classList.add('no-print');
    banner.style.display = 'block';
    banner.style.cursor = 'pointer';
    banner.title = 'Toca aquí para cambiar entre PAGADA y PENDIENTE';
    banner.onclick = toggleCurrentPaymentStatusInteractive;

    if (currentPaymentStatus === 'pending') {
        banner.style.backgroundColor = '#f8d7da';
        banner.style.color = '#842029';
        banner.style.border = '1px solid #f5c2c7';
        banner.innerHTML = '🔴 <strong>FACTURA PENDIENTE / SIN PAGAR:</strong> Quedará registrada como deuda en el historial. <span class="no-print" style="font-size:11px; text-decoration:underline; margin-left:10px;">(Toca aquí para cambiar a PAGADA)</span>';
    } else {
        banner.style.backgroundColor = '#d1e7dd';
        banner.style.color = '#0f5132';
        banner.style.border = '1px solid #badbcc';
        banner.innerHTML = '✅ <strong>FACTURA PAGADA:</strong> Registrada como cobrada. <span class="no-print" style="font-size:11px; text-decoration:underline; margin-left:10px;">(Toca aquí para cambiar a PENDIENTE)</span>';
    }
}

export function updateArchiveButtonVisibility() {
    const archiveBtn = document.getElementById('archive-invoice-btn');
    if (!archiveBtn) return;
    if (editingInvoiceId !== null && currentClient) {
        archiveBtn.style.display = 'inline-block';
    } else {
        archiveBtn.style.display = 'none';
    }
}

export function applyDocMode(mode, paymentStatus = 'paid') {
    currentDocMode = mode;
    currentPaymentStatus = paymentStatus;

    if (mode === 'inspection') {
        document.body.classList.add('mode-inspection');
        document.querySelectorAll('.mode-invoice-only').forEach(el => { el.style.display = 'none'; });
        document.querySelectorAll('.mode-inspection-only').forEach(el => { el.style.display = 'block'; });
        const addItemContainer = document.getElementById('addItemContainer');
        if (addItemContainer) addItemContainer.style.display = 'none';
        const descCol = document.getElementById('descHeaderCol');
        if (descCol) descCol.style.width = '90%';
    } else {
        document.body.classList.remove('mode-inspection');
        document.querySelectorAll('.mode-invoice-only').forEach(el => { el.style.display = ''; });
        document.querySelectorAll('.mode-inspection-only').forEach(el => { el.style.display = 'none'; });
        const addItemContainer = document.getElementById('addItemContainer');
        if (addItemContainer) addItemContainer.style.display = 'block';
        const descCol = document.getElementById('descHeaderCol');
        if (descCol) descCol.style.width = '70%';
    }
    updatePaymentStatusBanner();
    updateArchiveButtonVisibility();
}

export function resetInvoiceForm() {
    editingInvoiceId = null;
    currentPaymentStatus = 'paid';
    const addItemForm = document.getElementById('addItemForm');
    if (addItemForm) addItemForm.reset();

    const customDescriptionInput = document.getElementById('customDescription');
    if (customDescriptionInput) {
        customDescriptionInput.style.display = 'none';
        customDescriptionInput.value = '';
        customDescriptionInput.style.height = '42px';
    }

    const inspectionDescInput = document.getElementById('inspectionDescInput');
    if (inspectionDescInput) inspectionDescInput.value = '';

    const subtotalDisplay = document.getElementById('subtotal');
    const taxDisplay = document.getElementById('tax');
    const totalDisplay = document.getElementById('total');
    if (subtotalDisplay) subtotalDisplay.textContent = '$0.00';
    if (taxDisplay) taxDisplay.textContent = '$0.00';
    if (totalDisplay) totalDisplay.textContent = '$0.00';

    const tableBody = document.querySelector('#itemsTable tbody');
    if (tableBody) tableBody.innerHTML = '';
    itemCounter = 0;

    const carDetailsInputs = [
        'car-plate',
        'car-year',
        'car-make',
        'car-model',
        'car-mileage',
        'car-vin',
        'customer-phone',
        'customer-license'
    ].map(id => document.getElementById(id));

    carDetailsInputs.forEach(input => {
        if (!input) return;
        input.value = '';
        input.readOnly = false;
    });

    const customerNameInput = document.getElementById('customer-name');
    if (customerNameInput) customerNameInput.readOnly = false;

    const warrantyWarranted = document.getElementById('warranty-warranted');
    const warrantyNotWarranted = document.getElementById('warranty-not-warranted');
    if (warrantyWarranted) {
        warrantyWarranted.checked = false;
        warrantyWarranted.disabled = false;
    }
    if (warrantyNotWarranted) {
        warrantyNotWarranted.checked = false;
        warrantyNotWarranted.disabled = false;
    }
    updateArchiveButtonVisibility();
}

export function startNewInspection() {
    currentClient = null;
    resetInvoiceForm();
    applyDocMode('inspection', 'paid');

    const customerNameInput = document.getElementById('customer-name');
    const invoiceNumberDisplay = document.getElementById('invoiceNumberDisplay');
    const currentDateInput = document.getElementById('currentDateInput');

    if (customerNameInput) customerNameInput.readOnly = false;
    if (invoiceNumberDisplay) invoiceNumberDisplay.textContent = 'INS-' + String(getInvoiceNumber()).padStart(4, '0');
    if (currentDateInput) currentDateInput.value = getFormattedUSDateTime();

    if (window.showScreen) window.showScreen('invoice-content');
    document.getElementById('inspectionDescInput')?.focus();
}

export function startPendingInvoiceForClient(clientId) {
    startInvoiceForClient(clientId, 'pending');
}

export function startInvoiceForClient(clientId, paymentStatus = 'paid') {
    const clients = loadClients();
    currentClient = clients.find(c => Number(c.id) === Number(clientId));

    if (!currentClient) {
        alert('Error: Client not found.');
        if (window.showScreen) window.showScreen('main-menu');
        return;
    }

    resetInvoiceForm();
    applyDocMode('invoice', paymentStatus);

    const invoiceNumberToDisplay = getInvoiceNumber();
    const customerNameInput = document.getElementById('customer-name');
    const customerPhoneInput = document.getElementById('customer-phone');
    const invoiceNumberDisplay = document.getElementById('invoiceNumberDisplay');
    const currentDateInput = document.getElementById('currentDateInput');

    if (customerNameInput) {
        customerNameInput.value = currentClient.name;
        customerNameInput.readOnly = false;
    }
    if (customerPhoneInput) {
        customerPhoneInput.value = currentClient.phone === 'N/A' ? '' : currentClient.phone;
        customerPhoneInput.readOnly = false;
    }
    if (invoiceNumberDisplay) invoiceNumberDisplay.textContent = formatInvoiceNumber(invoiceNumberToDisplay);
    if (currentDateInput) currentDateInput.value = getFormattedUSDateTime();

    const datalist = document.getElementById('plate-suggestions');
    if (datalist) {
        datalist.innerHTML = '';
        currentClientVehiclesMap = {};

        const platesList = [];
        (currentClient.invoices || []).forEach(inv => {
            if (isInvoiceArchived(inv)) return;
            if (inv.carDetails && inv.carDetails.plate) {
                const plateVal = inv.carDetails.plate.trim().toUpperCase();
                const cleanPlate = plateVal.replace(/[\s-]/g, '');

                if (cleanPlate !== '' && !currentClientVehiclesMap[cleanPlate]) {
                    currentClientVehiclesMap[cleanPlate] = inv.carDetails;
                    platesList.push(plateVal);
                }
            }
        });

        platesList.sort(compareAlphaAZ).forEach(plateVal => {
            const option = document.createElement('option');
            option.value = plateVal;
            datalist.appendChild(option);
        });
    }

    if (window.showScreen) window.showScreen('invoice-content');
}

export function bindPlateAutocompleteListener() {
    const plateEl = document.getElementById('car-plate');
    if (!plateEl) return;
    plateEl.addEventListener('input', function () {
        const val = this.value.trim().toUpperCase().replace(/[\s-]/g, '');
        if (currentClientVehiclesMap[val]) {
            const vDetails = currentClientVehiclesMap[val];
            document.getElementById('car-year').value = vDetails.year || '';
            document.getElementById('car-make').value = vDetails.make || '';
            document.getElementById('car-model').value = vDetails.model || '';
            document.getElementById('car-vin').value = vDetails.vin || '';
        }
    });
}

export function addInspectionRow() {
    const input = document.getElementById('inspectionDescInput');
    const desc = input ? input.value.trim() : '';
    if (!desc) {
        alert('Please enter an inspection description.');
        return;
    }
    addItem(desc, 0, false);
    input.value = '';
    input.focus();
}

export function editSavedInvoice() {
    if (!currentlyViewedInvoice || !currentClient) return;

    const existingPaymentStatus = isInvoicePending(currentlyViewedInvoice) ? 'pending' : 'paid';
    resetInvoiceForm();
    applyDocMode(currentlyViewedInvoice.docMode || 'invoice', existingPaymentStatus);
    editingInvoiceId = currentlyViewedInvoice.id;
    updateArchiveButtonVisibility();

    const invoiceNumberDisplay = document.getElementById('invoiceNumberDisplay');
    const currentDateInput = document.getElementById('currentDateInput');
    const carPlateInput = document.getElementById('car-plate');
    const carVinInput = document.getElementById('car-vin');
    const customerNameInput = document.getElementById('customer-name');
    const customerPhoneInput = document.getElementById('customer-phone');
    const customerLicenseInput = document.getElementById('customer-license');
    const warrantyWarranted = document.getElementById('warranty-warranted');
    const warrantyNotWarranted = document.getElementById('warranty-not-warranted');

    if (invoiceNumberDisplay) invoiceNumberDisplay.textContent = formatInvoiceNumber(editingInvoiceId);
    if (currentDateInput) currentDateInput.value = normalizeDateStringToUS(currentlyViewedInvoice.date);

    document.getElementById('car-year').value = currentlyViewedInvoice.carDetails.year || '';
    document.getElementById('car-make').value = currentlyViewedInvoice.carDetails.make || '';
    document.getElementById('car-model').value = currentlyViewedInvoice.carDetails.model || '';
    document.getElementById('car-mileage').value = currentlyViewedInvoice.carDetails.mileage || '';
    if (carPlateInput) carPlateInput.value = currentlyViewedInvoice.carDetails.plate || '';
    if (carVinInput) carVinInput.value = currentlyViewedInvoice.carDetails.vin || '';

    if (customerNameInput) {
        customerNameInput.value = currentlyViewedInvoice.customerName || '';
        customerNameInput.readOnly = false;
    }
    if (customerPhoneInput) {
        customerPhoneInput.value = currentlyViewedInvoice.customerPhone || '';
        customerPhoneInput.readOnly = false;
    }
    if (customerLicenseInput) customerLicenseInput.value = currentlyViewedInvoice.customerLicense || '';

    if (warrantyWarranted) warrantyWarranted.checked = (currentlyViewedInvoice.warranty === 'Warranted');
    if (warrantyNotWarranted) warrantyNotWarranted.checked = (currentlyViewedInvoice.warranty === 'Not Warranted');

    (currentlyViewedInvoice.items || []).forEach(item => {
        const costVal = parseFloat(String(item.cost || '0').replace(/[^0-9.-]+/g, '')) || 0;
        addItem(item.description, costVal, item.taxable);
    });

    if (window.showScreen) window.showScreen('invoice-content');
}

export function viewSavedInvoice(invoice, backScreen = 'client-history-screen') {
    previousViewerScreen = backScreen;
    currentlyViewedInvoice = invoice;
    const isInspection = invoice.docMode === 'inspection';
    const pending = isInvoicePending(invoice);
    const archived = isInvoiceArchived(invoice);

    const viewerContentArea = document.getElementById('viewer-content-area');
    const invoiceTemplateHtml = window.invoiceTemplateHtml || document.getElementById('invoice-template').outerHTML;
    viewerContentArea.innerHTML = invoiceTemplateHtml;
    const target = viewerContentArea;

    target.querySelector('#invoiceNumberDisplay').textContent = formatInvoiceFolio(invoice);
    const viewerDateEl = target.querySelector('#currentDateInput');
    if (viewerDateEl) {
        viewerDateEl.value = normalizeDateStringToUS(invoice.date);
    }

    const details = invoice.carDetails || {};
    target.querySelector('#car-year').value = details.year || '';
    target.querySelector('#car-make').value = details.make || '';
    target.querySelector('#car-model').value = details.model || '';
    target.querySelector('#car-mileage').value = details.mileage || '';
    target.querySelector('#car-plate').value = details.plate || '';
    target.querySelector('#car-vin').value = details.vin || '';
    target.querySelector('#customer-name').value = invoice.customerName || '';
    target.querySelector('#customer-phone').value = invoice.customerPhone || '';
    target.querySelector('#customer-license').value = invoice.customerLicense || '';

    target.querySelector('#subtotal').textContent = invoice.subtotal || '$0.00';
    target.querySelector('#tax').textContent = invoice.tax || '$0.00';
    target.querySelector('#total').textContent = invoice.totalDue || '$0.00';

    const itemsTableBody = target.querySelector('#itemsTable tbody');
    itemsTableBody.innerHTML = '';
    (invoice.items || []).forEach((item, index) => {
        const row = document.createElement('tr');
        const taxBadge = (!isInspection && item.taxable) ? ' <span style="font-size:10px; color:#007bff; font-weight:bold;">[TAX]</span>' : '';
        const descHtml = escapeHtml(item.description).replace(/\n/g, '<br>');

        if (isInspection) {
            row.innerHTML = `
                <td class="text-center">${index + 1}</td>
                <td>${descHtml}${taxBadge}</td>
                <td></td>
            `;
        } else {
            row.innerHTML = `
                <td class="text-center">${index + 1}</td>
                <td>${descHtml}${taxBadge}</td>
                <td class="text-right">${escapeHtml(item.cost)}</td>
                <td></td>
            `;
        }
        itemsTableBody.appendChild(row);
    });

    const warrantedBox = target.querySelector('#warranty-warranted');
    const notWarrantedBox = target.querySelector('#warranty-not-warranted');
    warrantedBox.checked = (invoice.warranty === 'Warranted');
    notWarrantedBox.checked = (invoice.warranty === 'Not Warranted');

    if (isInspection) {
        target.querySelectorAll('.mode-invoice-only').forEach(el => { el.style.display = 'none'; });
        target.querySelector('#descHeaderCol').style.width = '90%';
    } else {
        target.querySelectorAll('.mode-invoice-only').forEach(el => { el.style.display = ''; });
        target.querySelector('#descHeaderCol').style.width = '70%';
    }

    target.querySelectorAll('input, select, button, textarea').forEach(el => {
        el.disabled = true;
        if (el.type === 'text' || el.type === 'number' || el.type === 'checkbox' || el.tagName === 'TEXTAREA') {
            el.readOnly = true;
        }
    });

    if (target.querySelector('#addItemContainer')) {
        target.querySelector('#addItemContainer').style.display = 'none';
    }
    if (target.querySelector('#addInspectionContainer')) {
        target.querySelector('#addInspectionContainer').style.display = 'none';
    }

    const restoreBtn = document.getElementById('viewer-restore-btn');
    if (restoreBtn) {
        restoreBtn.style.display = archived ? 'inline-block' : 'none';
    }

    let viewerBanner = target.querySelector('#payment-status-banner');
    if (!viewerBanner && !isInspection) {
        viewerBanner = document.createElement('div');
        viewerBanner.id = 'payment-status-banner';
        viewerBanner.className = 'no-print';
        viewerBanner.style.padding = '12px 16px';
        viewerBanner.style.borderRadius = '6px';
        viewerBanner.style.marginBottom = '15px';
        viewerBanner.style.fontSize = '13px';
        viewerBanner.style.textAlign = 'center';
        const invoiceBox = target.querySelector('#invoice-template') || target.firstElementChild;
        if (invoiceBox) {
            invoiceBox.insertBefore(viewerBanner, invoiceBox.firstChild);
        }
    }

    if (viewerBanner && !isInspection) {
        viewerBanner.className = 'no-print';
        viewerBanner.style.display = 'block';

        if (archived) {
            viewerBanner.style.cursor = 'default';
            viewerBanner.style.backgroundColor = '#6c757d';
            viewerBanner.style.color = '#ffffff';
            viewerBanner.style.border = '1px solid #495057';
            viewerBanner.innerHTML = '📦 <strong>FACTURA ARCHIVADA (DUPLICADA / ERRÓNEA):</strong> No suma dinero, no aparece en deudas ni altera folios.';
            viewerBanner.onclick = null;
        } else {
            viewerBanner.style.cursor = 'pointer';
            viewerBanner.style.pointerEvents = 'auto';
            viewerBanner.title = 'Toca aquí para cambiar entre PAGADA y PENDIENTE';

            if (pending) {
                viewerBanner.style.backgroundColor = '#dc3545';
                viewerBanner.style.color = '#ffffff';
                viewerBanner.style.border = '1px solid #b02a37';
                viewerBanner.innerHTML = '🔴 <strong>FACTURA PENDIENTE / SIN PAGAR</strong> <span class="no-print" style="font-size:12px; text-decoration:underline; margin-left:10px;">(Toca aquí para marcar como PAGADA)</span>';
            } else {
                viewerBanner.style.backgroundColor = '#28a745';
                viewerBanner.style.color = '#ffffff';
                viewerBanner.style.border = '1px solid #1e7e34';
                viewerBanner.innerHTML = '✅ <strong>FACTURA PAGADA</strong> <span class="no-print" style="font-size:12px; text-decoration:underline; margin-left:10px;">(Toca aquí para pasar a PENDIENTE)</span>';
            }

            viewerBanner.onclick = function (e) {
                e.preventDefault();
                e.stopPropagation();
                if (currentClient && currentClient.id) {
                    toggleInvoicePaymentStatus(currentClient.id, invoice.id);
                }
            };
        }
    }

    if (window.showScreen) window.showScreen('invoice-viewer');
}

export function goBackFromViewer() {
    if (previousViewerScreen === 'search-invoices-screen') {
        window.showScreen('search-invoices-screen');
    } else if (previousViewerScreen === 'vehicle-history-screen') {
        window.showScreen('vehicle-history-screen');
    } else if (previousViewerScreen === 'monthly-summary-screen') {
        window.showScreen('monthly-summary-screen');
    } else if (previousViewerScreen === 'debts-screen') {
        window.showScreen('debts-screen');
    } else if (previousViewerScreen === 'archive-screen') {
        window.showScreen('archive-screen');
    } else if (currentClient && currentClient.id && window.showClientHistory) {
        window.showClientHistory(currentClient.id);
    } else {
        window.showScreen('main-menu');
    }
}

export function calculateTotals() {
    const tableBody = document.querySelector('#itemsTable tbody');
    const subtotalDisplay = document.getElementById('subtotal');
    const taxDisplay = document.getElementById('tax');
    const totalDisplay = document.getElementById('total');
    if (!tableBody || !subtotalDisplay || !taxDisplay || !totalDisplay) return;

    let subtotal = 0;
    let taxableSubtotal = 0;

    tableBody.querySelectorAll('tr').forEach(row => {
        const itemTotal = parseFloat(row.getAttribute('data-total'));
        const isTaxable = row.getAttribute('data-taxable') === 'true';

        if (!isNaN(itemTotal)) {
            subtotal += itemTotal;
            if (isTaxable) {
                taxableSubtotal += itemTotal;
            }
        }
    });

    const taxAmount = taxableSubtotal * BILLING_CONFIG.TAX_RATE;
    const totalDue = subtotal + taxAmount;

    subtotalDisplay.textContent = formatPrice(subtotal);
    taxDisplay.textContent = formatPrice(taxAmount);
    totalDisplay.textContent = formatPrice(totalDue);
}

export function updateRowPriceInline(inputEl) {
    const row = inputEl.closest('tr');
    if (!row) return;
    const val = parseFloat(inputEl.value);
    const cleanVal = (!isNaN(val) && val >= 0) ? val : 0;
    row.setAttribute('data-total', cleanVal.toFixed(2));
    calculateTotals();
}

export function addItem(description, itemTotal, isTaxable = false) {
    const tableBody = document.querySelector('#itemsTable tbody');
    if (!tableBody) return;
    itemCounter++;

    const newRow = document.createElement('tr');
    newRow.setAttribute('data-total', itemTotal.toFixed(2));
    newRow.setAttribute('data-taxable', isTaxable);

    const taxBadge = (currentDocMode === 'invoice' && isTaxable) ? ' <span class="inline-tax-badge" style="font-size:10px; color:#007bff; font-weight:bold; user-select:none;">[TAX]</span>' : '';
    const descHtml = escapeHtml(description).replace(/\n/g, '<br>');

    if (currentDocMode === 'inspection') {
        newRow.innerHTML = `
            <td class="text-center">${itemCounter}</td>
            <td class="item-desc-cell">
                <div class="editable-desc-area" contenteditable="true" spellcheck="false" title="Toca para seguir escribiendo o editar">${descHtml}</div>
            </td>
            <td class="text-center no-print"><span class="delete-btn" onclick="deleteItem(this)">X</span></td>
        `;
    } else {
        newRow.innerHTML = `
            <td class="text-center">${itemCounter}</td>
            <td class="item-desc-cell">
                <div class="editable-desc-area" contenteditable="true" spellcheck="false" title="Toca para seguir escribiendo o editar">${descHtml}</div>${taxBadge}
            </td>
            <td class="text-right">
                <span class="print-only-price">${formatPrice(itemTotal)}</span>
                <input type="number" class="inline-price-input no-print" step="0.01" min="0" value="${itemTotal.toFixed(2)}" oninput="updateRowPriceInline(this)" onblur="this.value = (parseFloat(this.value)||0).toFixed(2); this.parentElement.querySelector('.print-only-price').textContent = formatPrice(parseFloat(this.value)||0);" title="Editar costo">
            </td>
            <td class="text-center no-print"><span class="delete-btn" onclick="deleteItem(this)">X</span></td>
        `;
    }

    const editableArea = newRow.querySelector('.editable-desc-area');
    if (editableArea) {
        editableArea.addEventListener('input', function () {
            newRow.children[1].setAttribute('data-raw-desc', this.innerText.trim());
        });
    }

    newRow.children[1].setAttribute('data-raw-desc', description);

    tableBody.appendChild(newRow);
    if (currentDocMode === 'invoice') {
        calculateTotals();
    }
}

export function deleteItem(button) {
    const row = button.closest('tr');
    if (!row) return;
    row.remove();
    const tableBody = document.querySelector('#itemsTable tbody');
    let index = 1;
    tableBody.querySelectorAll('tr').forEach(r => {
        r.children[0].textContent = index++;
    });
    if (currentDocMode === 'invoice') {
        calculateTotals();
    }
}

export function printInvoicePrompt() {
    window.print();
}

window.getCurrentClient = getCurrentClient;
window.getEditingInvoiceId = getEditingInvoiceId;
window.getCurrentlyViewedInvoice = getCurrentlyViewedInvoice;
window.getPreviousViewerScreen = getPreviousViewerScreen;
window.getCurrentDocMode = getCurrentDocMode;
window.getCurrentPaymentStatus = getCurrentPaymentStatus;
window.setInvoiceSessionState = setInvoiceSessionState;
window.toggleCurrentPaymentStatusInteractive = toggleCurrentPaymentStatusInteractive;
window.applyDocMode = applyDocMode;
window.resetInvoiceForm = resetInvoiceForm;
window.startNewInspection = startNewInspection;
window.startPendingInvoiceForClient = startPendingInvoiceForClient;
window.startInvoiceForClient = startInvoiceForClient;
window.addInspectionRow = addInspectionRow;
window.editSavedInvoice = editSavedInvoice;
window.viewSavedInvoice = viewSavedInvoice;
window.goBackFromViewer = goBackFromViewer;
window.updateRowPriceInline = updateRowPriceInline;
window.deleteItem = deleteItem;
window.printInvoicePrompt = printInvoicePrompt;
window.formatPrice = formatPrice;