import React, { useState } from 'react';
import { Invoice, PaymentStatus } from '../types';
import { formatCurrency } from '../utils/vatCalculations';
import { storage, isDemoInvoice } from '../utils/storage';
import { auth } from '../utils/firebase';
import { fullTwoWayGoogleCloudSync, signInWithGoogleCloud } from '../utils/googleCloudSync';
import { Language, translations } from '../utils/translations';
import {
  Search,
  Eye,
  FileEdit,
  Copy,
  Trash2,
  Plus,
  Printer,
  Smartphone,
  X,
  RefreshCw,
} from 'lucide-react';
import { WhatsAppIcon } from './WhatsAppIcon';
import { WhatsAppShareModal } from './WhatsAppShareModal';
import { SmsShareModal } from './SmsShareModal';

interface InvoiceHistoryProps {
  invoices: Invoice[];
  onRefresh: () => void;
  onViewInvoice: (invoice: Invoice) => void;
  onEditInvoice: (invoice: Invoice) => void;
  onDuplicateInvoice: (invoice: Invoice) => void;
  onNewInvoice: () => void;
  lang: Language;
  onPrintInvoice?: (invoice: Invoice) => void;
}

export const InvoiceHistory: React.FC<InvoiceHistoryProps> = ({
  invoices,
  onRefresh,
  onViewInvoice,
  onEditInvoice,
  onDuplicateInvoice,
  onNewInvoice,
  lang,
  onPrintInvoice,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [whatsAppModalInvoice, setWhatsAppModalInvoice] = useState<Invoice | null>(null);
  const [smsModalInvoice, setSmsModalInvoice] = useState<Invoice | null>(null);
  const [deletingInvoice, setDeletingInvoice] = useState<Invoice | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const t = translations[lang].history;
  const isRtl = lang === 'ar';

  const handleSyncFromCloud = async () => {
    setIsSyncing(true);
    setSyncNotice(null);
    try {
      // 1. Merge any persisted invoices on local disk cache (/api/invoices)
      const localList = storage.getInvoices();
      const map = new Map<string, Invoice>();
      localList.forEach((inv) => map.set(inv.id, inv));
      try {
        const srvRes = await fetch('/api/invoices');
        if (srvRes.ok) {
          const srvJson = await srvRes.json();
          if (Array.isArray(srvJson?.invoices)) {
            srvJson.invoices.forEach((inv: Invoice) => {
              if (inv && !isDemoInvoice(inv) && !map.has(inv.id)) {
                map.set(inv.id, inv);
              }
            });
          }
        }
      } catch {
        // Ignore offline/static hosting fetch failure
      }

      const preMerged = Array.from(map.values()).sort(
        (a, b) => new Date(b.issueDate || b.createdAt || 0).getTime() - new Date(a.issueDate || a.createdAt || 0).getTime()
      );
      storage.saveInvoices(preMerged);

      // 2. If not signed in to Google Cloud, prompt Google sign-in
      if (!auth.currentUser) {
        await signInWithGoogleCloud();
      }

      // 3. Full two-way sync with Google Cloud Firestore
      const res = await fullTwoWayGoogleCloudSync({
        invoices: storage.getInvoices(),
        purchaseInvoices: storage.getPurchaseInvoices(),
        customers: storage.getCustomers(),
        suppliers: storage.getSuppliers(),
        products: storage.getProducts(),
        company: storage.getCompany(),
      });

      if (res.success) {
        storage.saveInvoices(res.invoices);
        storage.savePurchaseInvoices(res.purchaseInvoices);
        storage.saveCustomers(res.customers);
        storage.saveSuppliers(res.suppliers);
        storage.saveProducts(res.products);
        if (res.company) storage.saveCompany(res.company);
        onRefresh();
        setSyncNotice(
          isRtl
            ? `تمت المزامنة مع Google Cloud (${res.invoices.length} فاتورة مبيعات)`
            : `Synced with Google Cloud (${res.invoices.length} sales invoices)`
        );
      } else {
        onRefresh();
        setSyncNotice(
          isRtl
            ? `تم تحديث السجل المحلي (${preMerged.length} فاتورة)`
            : `Local list refreshed (${preMerged.length} invoices)`
        );
      }
    } catch {
      onRefresh();
      setSyncNotice(
        isRtl
          ? `تم تحديث السجل المحلي (${storage.getInvoices().length})`
          : `Local list refreshed (${storage.getInvoices().length})`
      );
    } finally {
      setIsSyncing(false);
    }
  };

  // Handle Quick Payment Status Change
  const handleTogglePayment = (inv: Invoice, nextStatus: PaymentStatus) => {
    storage.updateInvoicePaymentStatus(inv.id, nextStatus);
    onRefresh();
  };

  // Filtering (strictly null-safe so partial/cloud invoices never crash the view)
  const filteredInvoices = (invoices || []).filter((inv) => {
    if (!inv) return false;
    const term = searchTerm.toLowerCase().trim();
    const invNum = (inv.invoiceNumber || '').toLowerCase();
    const custAr = (inv.customer?.nameAr || '').toLowerCase();
    const custEn = (inv.customer?.nameEn || '').toLowerCase();
    const custPhone = inv.customer?.phone || '';

    const matchesSearch =
      !term ||
      invNum.includes(term) ||
      custAr.includes(term) ||
      custEn.includes(term) ||
      custPhone.includes(term);

    if (!matchesSearch) return false;

    if (statusFilter !== 'ALL') {
      if (statusFilter === 'PAID' && inv.paymentStatus !== 'PAID') return false;
      if (statusFilter === 'UNPAID' && inv.paymentStatus !== 'UNPAID') return false;
      if (statusFilter === 'DRAFT' && inv.status !== 'DRAFT') return false;
    }

    if (dateFrom && (inv.issueDate || '') < dateFrom) return false;
    if (dateTo && (inv.issueDate || '') > dateTo) return false;

    return true;
  });

  return (
    <div className="space-y-5" dir={isRtl ? 'rtl' : 'ltr'}>
      {/* Top Header & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-4 sm:p-5 rounded-xl border border-slate-200 shadow-xs">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            {t.title}{' '}
            <span className="text-xs font-mono font-bold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-md border border-blue-200">
              {invoices.length}
            </span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {t.subtitle}
          </p>
        </div>

        <div className="flex items-center flex-wrap gap-2">
          <button
            type="button"
            onClick={handleSyncFromCloud}
            disabled={isSyncing}
            className="px-3 py-2 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg transition inline-flex items-center gap-1.5 disabled:opacity-60"
            title={isRtl ? 'تحديث ومزامنة الفواتير من السحابة' : 'Refresh & Sync from Cloud'}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin text-blue-600' : 'text-slate-600'}`} />
            <span>{isRtl ? 'تحديث السجل' : 'Refresh / Sync'}</span>
          </button>

          <button
            type="button"
            onClick={onNewInvoice}
            className="px-4 py-2 text-xs sm:text-sm font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition inline-flex items-center gap-1.5 shadow-xs"
          >
            <Plus className="w-4 h-4" />
            {translations[lang].nav.newInvoiceBtn}
          </button>
        </div>
      </div>

      {syncNotice && (
        <div className="px-4 py-2.5 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-xs font-bold flex items-center justify-between">
          <span>{syncNotice}</span>
          <button
            type="button"
            onClick={() => setSyncNotice(null)}
            className="p-0.5 text-emerald-600 hover:text-emerald-900"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Filters Strip */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          {/* Search */}
          <div className="sm:col-span-5 relative">
            <Search className={`w-4 h-4 text-slate-400 absolute top-2.5 ${isRtl ? 'right-3' : 'left-3'}`} />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={t.searchPlaceholder}
              className={`w-full text-xs py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                isRtl ? 'pr-9 pl-3' : 'pl-9 pr-3'
              }`}
            />
          </div>

          {/* Status Filter */}
          <div className="sm:col-span-3">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full text-xs p-2 rounded-lg border border-slate-300 bg-white"
            >
              <option value="ALL">{t.allStatuses}</option>
              <option value="PAID">{t.paidOnly}</option>
              <option value="UNPAID">{t.unpaidOnly}</option>
              <option value="DRAFT">{t.draftsOnly}</option>
            </select>
          </div>

          {/* From Date */}
          <div className="sm:col-span-2">
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-full text-xs p-2 rounded-lg border border-slate-300"
              title="From Date"
            />
          </div>

          {/* To Date */}
          <div className="sm:col-span-2">
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-full text-xs p-2 rounded-lg border border-slate-300"
              title="To Date"
            />
          </div>
        </div>
      </div>

      {/* Invoices List */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        {filteredInvoices.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <div className="text-slate-400 text-sm font-semibold">{t.noInvoicesFound}</div>
            <div className="flex items-center justify-center flex-wrap gap-2">
              <button
                type="button"
                onClick={handleSyncFromCloud}
                disabled={isSyncing}
                className="px-3.5 py-2 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg transition inline-flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                <span>{isRtl ? 'جلب الفواتير من السحابة' : 'Sync from Cloud'}</span>
              </button>
              <button
                type="button"
                onClick={onNewInvoice}
                className="px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                <span>{translations[lang].nav.newInvoiceBtn}</span>
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Mobile Cards View */}
            <div className="md:hidden divide-y divide-slate-100">
              {filteredInvoices.map((inv) => {
                const customerName = isRtl
                  ? inv.customer?.nameAr || inv.customer?.nameEn || 'عميل نقدي'
                  : inv.customer?.nameEn || inv.customer?.nameAr || 'Cash Customer';
                return (
                  <div key={inv.id} className="p-4 space-y-3 hover:bg-slate-50/70 transition">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-mono font-extrabold text-sm text-slate-900 flex items-center gap-1.5">
                          <span>{inv.invoiceNumber || inv.id}</span>
                          {inv.status === 'DRAFT' && (
                            <span className="text-[10px] bg-amber-50 text-amber-700 border border-amber-200 px-1.5 py-0.5 rounded font-sans">
                              {translations[lang].dashboard.draftBadge}
                            </span>
                          )}
                        </div>
                        <div className="text-xs font-bold text-slate-700 mt-0.5">{customerName}</div>
                        <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                          {inv.issueDate} {inv.customer?.phone ? `• ${inv.customer.phone}` : ''}
                        </div>
                      </div>
                      <div className={isRtl ? 'text-left' : 'text-right'}>
                        <div className="font-mono font-black text-sm text-slate-900">
                          {formatCurrency(Number(inv.grandTotal || 0))} SAR
                        </div>
                        <div className="text-[10px] font-mono text-blue-700 font-semibold">
                          VAT: {formatCurrency(Number(inv.totalVat || 0))}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <select
                        value={inv.paymentStatus || 'PAID'}
                        onChange={(e) => handleTogglePayment(inv, e.target.value as PaymentStatus)}
                        className={`text-[11px] font-bold px-2.5 py-1.5 rounded-lg border cursor-pointer focus:outline-none ${
                          inv.paymentStatus === 'PAID'
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                            : inv.paymentStatus === 'PARTIALLY_PAID'
                            ? 'bg-amber-50 text-amber-800 border-amber-300'
                            : 'bg-rose-50 text-rose-800 border-rose-300'
                        }`}
                      >
                        <option value="PAID">{translations[lang].editor.paidFull}</option>
                        <option value="UNPAID">{translations[lang].editor.unpaid}</option>
                        <option value="PARTIALLY_PAID">{translations[lang].editor.partiallyPaid}</option>
                      </select>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onViewInvoice(inv)}
                          className="p-2 text-slate-600 hover:text-blue-600 bg-slate-100 rounded-lg"
                          title={isRtl ? 'معاينة' : 'View'}
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setWhatsAppModalInvoice(inv)}
                          className="p-2 text-[#25D366] bg-emerald-50 border border-emerald-200 rounded-lg"
                          title="WhatsApp"
                        >
                          <WhatsAppIcon className="w-4 h-4 text-[#25D366]" />
                        </button>
                        <button
                          type="button"
                          onClick={() => (onPrintInvoice ? onPrintInvoice(inv) : onViewInvoice(inv))}
                          className="p-2 text-slate-700 bg-slate-100 rounded-lg"
                          title={isRtl ? 'طباعة' : 'Print'}
                        >
                          <Printer className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onEditInvoice(inv)}
                          className="p-2 text-amber-700 bg-amber-50 border border-amber-200 rounded-lg"
                          title={isRtl ? 'تعديل' : 'Edit'}
                        >
                          <FileEdit className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingInvoice(inv)}
                          className="p-2 text-rose-600 bg-rose-50 border border-rose-200 rounded-lg"
                          title={isRtl ? 'حذف' : 'Delete'}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table View */}
            <div className="hidden md:block overflow-x-auto">
              <table className={`w-full text-xs ${isRtl ? 'text-right' : 'text-left'}`}>
                <thead className="bg-slate-50 text-slate-700 font-semibold border-b border-slate-200">
                  <tr>
                    <th className="p-3">{translations[lang].dashboard.invNumber}</th>
                    <th className="p-3">{translations[lang].dashboard.dateTime}</th>
                    <th className="p-3">{translations[lang].dashboard.customer}</th>
                    <th className="p-3 text-center">{translations[lang].dashboard.pricingMode}</th>
                    <th className="p-3 text-center">{t.itemsCount}</th>
                    <th className="p-3 text-center">{t.vatAmount}</th>
                    <th className="p-3 text-center">{t.totalDue}</th>
                    <th className="p-3 text-center">{t.paymentStatus}</th>
                    <th className="p-3 text-center min-w-[140px]">{t.actions}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredInvoices.map((inv) => {
                    const customerName = isRtl
                      ? inv.customer?.nameAr || inv.customer?.nameEn || 'عميل نقدي'
                      : inv.customer?.nameEn || inv.customer?.nameAr || 'Cash Customer';
                    return (
                      <tr key={inv.id} className="hover:bg-slate-50/80 transition">
                        <td className="p-3 font-mono font-bold text-slate-900">
                          {inv.invoiceNumber || inv.id}
                          {inv.status === 'DRAFT' && (
                            <span className="mx-1.5 text-[9px] bg-amber-50 text-amber-700 border border-amber-200 px-1 py-0.5 rounded font-sans">
                              {translations[lang].dashboard.draftBadge}
                            </span>
                          )}
                        </td>
                        <td className="p-3 font-mono text-slate-600">
                          {inv.issueDate || '-'}
                        </td>
                        <td className="p-3">
                          <div className="font-semibold text-slate-900">{customerName}</div>
                          {inv.customer?.phone && (
                            <div className="text-[10px] text-slate-400 font-mono">{inv.customer.phone}</div>
                          )}
                        </td>
                        <td className="p-3 text-center">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                              inv.pricingMode === 'INCLUSIVE'
                                ? 'bg-blue-50 text-blue-700'
                                : 'bg-purple-50 text-purple-700'
                            }`}
                          >
                            {inv.pricingMode === 'INCLUSIVE'
                              ? translations[lang].dashboard.inclusiveBadge
                              : translations[lang].dashboard.exclusiveBadge}
                          </span>
                        </td>
                        <td className="p-3 text-center font-mono">{inv.items?.length ?? 0}</td>
                        <td className="p-3 text-center font-mono font-semibold text-blue-700">
                          {formatCurrency(Number(inv.totalVat || 0))} SAR
                        </td>
                        <td className="p-3 text-center font-mono font-extrabold text-slate-900">
                          {formatCurrency(Number(inv.grandTotal || 0))} SAR
                        </td>
                        <td className="p-3 text-center">
                          <select
                            value={inv.paymentStatus || 'PAID'}
                            onChange={(e) => handleTogglePayment(inv, e.target.value as PaymentStatus)}
                            className={`text-[10px] font-bold px-2 py-1 rounded-md border cursor-pointer focus:outline-none ${
                              inv.paymentStatus === 'PAID'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                : inv.paymentStatus === 'PARTIALLY_PAID'
                                ? 'bg-amber-50 text-amber-800 border-amber-300'
                                : 'bg-rose-50 text-rose-800 border-rose-300'
                            }`}
                          >
                            <option value="PAID">{translations[lang].editor.paidFull}</option>
                            <option value="UNPAID">{translations[lang].editor.unpaid}</option>
                            <option value="PARTIALLY_PAID">{translations[lang].editor.partiallyPaid}</option>
                          </select>
                        </td>
                        <td className="p-3 text-center">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={() => onViewInvoice(inv)}
                              title={isRtl ? 'معاينة' : 'View'}
                              className="p-1.5 text-slate-600 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition"
                            >
                              <Eye className="w-4 h-4" />
                            </button>

                            <button
                              type="button"
                              onClick={() => setSmsModalInvoice(inv)}
                              title={isRtl ? 'إرسال الفاتورة عبر رسالة SMS لشريحة العميل باسم Markaz Al Malk Paint وبدون إظهار رقمك الشخصي' : 'Send invoice via SMS as Markaz Al Malk Paint'}
                              className="p-1.5 text-blue-800 hover:text-blue-950 hover:bg-blue-100 rounded-lg transition bg-blue-50 border border-blue-200"
                            >
                              <Smartphone className="w-4 h-4 text-blue-700" />
                            </button>

                            <button
                              type="button"
                              onClick={() => setWhatsAppModalInvoice(inv)}
                              title={isRtl ? 'إرسال الفاتورة عبر واتساب إلى رقم العميل' : 'Send via WhatsApp to customer'}
                              className="p-1.5 text-[#25D366] hover:bg-emerald-50 rounded-lg transition"
                            >
                              <WhatsAppIcon className="w-4 h-4 text-[#25D366]" />
                            </button>

                            <button
                              type="button"
                              onClick={() => (onPrintInvoice ? onPrintInvoice(inv) : onViewInvoice(inv))}
                              title={isRtl ? 'معاينة وطباعة الفاتورة' : 'Print Preview'}
                              className="p-1.5 text-slate-600 hover:text-emerald-700 hover:bg-emerald-50 rounded-lg transition"
                            >
                              <Printer className="w-4 h-4" />
                            </button>

                            <button
                              type="button"
                              onClick={() => onEditInvoice(inv)}
                              title="Edit"
                              className="p-1.5 text-slate-600 hover:text-amber-600 hover:bg-amber-50 rounded-lg transition"
                            >
                              <FileEdit className="w-4 h-4" />
                            </button>

                            <button
                              type="button"
                              onClick={() => onDuplicateInvoice(inv)}
                              title="Duplicate"
                              className="p-1.5 text-slate-600 hover:text-emerald-600 hover:bg-emerald-50 rounded-lg transition"
                            >
                              <Copy className="w-4 h-4" />
                            </button>

                            <button
                              type="button"
                              onClick={() => setDeletingInvoice(inv)}
                              title={isRtl ? 'حذف هذه الفاتورة نهائياً' : 'Delete Invoice'}
                              className="p-1.5 text-rose-600 hover:text-white hover:bg-rose-600 bg-rose-50 hover:bg-rose-600 border border-rose-200 rounded-lg transition shadow-2xs"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* In-App Delete Invoice Confirmation Modal (100% reliable inside iFrames) */}
      {deletingInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs font-sans">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-rose-200 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5 text-rose-600 font-extrabold text-base">
                <div className="w-9 h-9 rounded-xl bg-rose-100 flex items-center justify-center">
                  <Trash2 className="w-5 h-5 text-rose-600" />
                </div>
                <span>{isRtl ? 'تأكيد حذف فاتورة المبيعات' : 'Confirm Invoice Deletion'}</span>
              </div>
              <button
                type="button"
                onClick={() => setDeletingInvoice(null)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3.5 bg-rose-50/70 border border-rose-200 rounded-xl space-y-2 text-xs">
              <div className="flex justify-between items-center text-slate-700">
                <span className="font-semibold">{isRtl ? 'رقم الفاتورة:' : 'Invoice No:'}</span>
                <span className="font-mono font-black text-rose-700 text-sm">{deletingInvoice.invoiceNumber}</span>
              </div>
              <div className="flex justify-between items-center text-slate-700">
                <span className="font-semibold">{isRtl ? 'العميل:' : 'Customer:'}</span>
                <span className="font-bold text-slate-900">
                  {isRtl
                    ? deletingInvoice.customer?.nameAr || deletingInvoice.customer?.nameEn || 'عميل نقدي'
                    : deletingInvoice.customer?.nameEn || deletingInvoice.customer?.nameAr || 'Cash Customer'}
                </span>
              </div>
              <div className="flex justify-between items-center text-slate-700">
                <span className="font-semibold">{isRtl ? 'المبلغ الإجمالي:' : 'Grand Total:'}</span>
                <span className="font-mono font-black text-slate-900">
                  {formatCurrency(Number(deletingInvoice.grandTotal || 0))} SAR
                </span>
              </div>
              <div className="flex justify-between items-center text-slate-700">
                <span className="font-semibold">{isRtl ? 'تاريخ الفاتورة:' : 'Date:'}</span>
                <span className="font-mono text-slate-600">{deletingInvoice.issueDate}</span>
              </div>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              {isRtl
                ? 'هل أنت متأكد من رغبتك في حذف هذه الفاتورة نهائياً؟ سيتم إزالتها من النظام وحسابات المبيعات فوراً.'
                : 'Are you sure you want to permanently delete this sales invoice? It will be removed from your records immediately.'}
            </p>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setDeletingInvoice(null)}
                className="px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100 rounded-xl transition border border-slate-300"
              >
                {isRtl ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => {
                  storage.deleteInvoice(deletingInvoice.id);
                  setDeletingInvoice(null);
                  onRefresh();
                }}
                className="px-5 py-2.5 text-xs font-black text-white bg-rose-600 hover:bg-rose-700 active:bg-rose-800 rounded-xl transition shadow-md shadow-rose-600/30 inline-flex items-center gap-1.5"
              >
                <Trash2 className="w-4 h-4" />
                <span>{isRtl ? 'نعم، احذف الفاتورة نهائياً' : 'Yes, Delete Permanently'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* WhatsApp Share Modal */}
      {whatsAppModalInvoice && (
        <WhatsAppShareModal
          isOpen={!!whatsAppModalInvoice}
          onClose={() => setWhatsAppModalInvoice(null)}
          invoice={whatsAppModalInvoice}
          lang={lang}
          containerId="printable-invoice-container"
          onInvoiceUpdated={() => {
            onRefresh();
          }}
        />
      )}

      {/* Branded SMS Send Modal (Markaz Al Malk Paint) */}
      {smsModalInvoice && (
        <SmsShareModal
          isOpen={!!smsModalInvoice}
          onClose={() => setSmsModalInvoice(null)}
          invoice={smsModalInvoice}
          lang={lang}
          onInvoiceUpdated={() => {
            onRefresh();
          }}
        />
      )}
    </div>
  );
};
