import React, { useState, useEffect } from 'react';
import {
  Invoice,
  CompanyProfile,
  Customer,
  InvoiceItem,
  PricingMode,
  PurchaseInvoice,
  Supplier,
} from './types';
import { storage, isDemoInvoice } from './utils/storage';
import { Language } from './utils/translations';
import { Navbar, NavTab } from './components/Navbar';
import { Dashboard } from './components/Dashboard';
import { InvoiceEditor } from './components/InvoiceEditor';
import { InvoicePreview } from './components/InvoicePreview';
import { InvoiceHistory } from './components/InvoiceHistory';
import { CustomerManager } from './components/CustomerManager';
import { ProductManager } from './components/ProductManager';
import { CompanySettings } from './components/CompanySettings';
import { VatTestCasesModal } from './components/VatTestCasesModal';
import { PrintPreviewModal } from './components/PrintPreviewModal';
import { CustomerInvoiceView } from './components/CustomerInvoiceView';
import { GoogleCloudSyncModal } from './components/GoogleCloudSyncModal';
import { PurchaseInvoiceEditor } from './components/PurchaseInvoiceEditor';
import { PurchaseInvoicePreview } from './components/PurchaseInvoicePreview';
import { PurchaseHistory } from './components/PurchaseHistory';
import { SupplierManager } from './components/SupplierManager';
import { ReportsView } from './components/ReportsView';
import { PwaInstallBanner } from './components/PwaInstallBanner';
import { PlayStoreGuideModal } from './components/PlayStoreGuideModal';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from './utils/firebase';
import { fullTwoWayGoogleCloudSync } from './utils/googleCloudSync';

const LANG_STORAGE_KEY = 'saudi_invoice_app_language';

export default function App() {
  const [lang, setLang] = useState<Language>(() => {
    const saved = localStorage.getItem(LANG_STORAGE_KEY);
    return saved === 'en' ? 'en' : 'ar';
  });

  const [activeTab, setActiveTab] = useState<NavTab>('DASHBOARD');
  const [invoices, setInvoices] = useState<Invoice[]>(() => storage.getInvoices());
  const [company, setCompany] = useState<CompanyProfile>(() => storage.getCompany());
  
  // Selected invoice for View/Print
  const [currentInvoice, setCurrentInvoice] = useState<Invoice | null>(() => {
    const list = storage.getInvoices();
    return list.length > 0 ? list[0] : null;
  });

  // Invoice being edited
  const [editingInvoice, setEditingInvoice] = useState<Invoice | null>(null);

  // Purchase Invoices State
  const [purchaseInvoices, setPurchaseInvoices] = useState<PurchaseInvoice[]>(() =>
    storage.getPurchaseInvoices()
  );
  const [currentPurchaseInvoice, setCurrentPurchaseInvoice] = useState<PurchaseInvoice | null>(() => {
    const pList = storage.getPurchaseInvoices();
    return pList.length > 0 ? pList[0] : null;
  });
  const [editingPurchaseInvoice, setEditingPurchaseInvoice] = useState<PurchaseInvoice | null>(null);

  // Print Preview Modal State
  const [printPreviewInvoice, setPrintPreviewInvoice] = useState<Invoice | null>(null);

  // Modals & Cloud Auth State
  const [isVatTestOpen, setIsVatTestOpen] = useState(false);
  const [isGoogleCloudModalOpen, setIsGoogleCloudModalOpen] = useState(false);
  const [isCloudConnected, setIsCloudConnected] = useState<boolean>(() => !!auth.currentUser);
  const [isInstallModalOpen, setIsInstallModalOpen] = useState(false);
  const [isPlayStoreModalOpen, setIsPlayStoreModalOpen] = useState(false);
  const [manualLookupError, setManualLookupError] = useState<string | null>(null);

  // Customer Public View Mode (when opened via link from WhatsApp / SMS)
  const [isCustomerPublicMode, setIsCustomerPublicMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    return params.has('inv') || params.has('invoice') || params.has('id') || params.has('invoiceId');
  });

  const [publicViewInvoice, setPublicViewInvoice] = useState<Invoice | null>(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    const targetNo = params.get('inv') || params.get('invoice');
    const targetId = params.get('id') || params.get('invoiceId');
    const list = storage.getInvoices();
    if (targetNo) {
      const found = list.find((i) => i.invoiceNumber.toLowerCase() === targetNo.toLowerCase());
      if (found) return found;
    }
    if (targetId) {
      const found = list.find((i) => i.id === targetId);
      if (found) return found;
    }
    return null;
  });

  const [customerLookupFailed, setCustomerLookupFailed] = useState(false);
  const [manualInvoiceInput, setManualInvoiceInput] = useState('');

  // Restore any persisted server disk invoices, bulk sync local invoices, and auto-sync with Google Cloud Firestore
  useEffect(() => {
    const syncDiskAndLocal = async () => {
      const localList = storage.getInvoices();
      const map = new Map<string, Invoice>();
      localList.forEach((inv) => map.set(inv.id, inv));

      try {
        const res = await fetch('/api/invoices');
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data?.invoices) && data.invoices.length > 0) {
            let added = false;
            data.invoices.forEach((inv: Invoice) => {
              if (inv && !isDemoInvoice(inv) && !map.has(inv.id)) {
                map.set(inv.id, inv);
                added = true;
              }
            });
            if (added) {
              const merged = Array.from(map.values()).sort(
                (a, b) =>
                  new Date(b.issueDate || b.createdAt || 0).getTime() -
                  new Date(a.issueDate || a.createdAt || 0).getTime()
              );
              storage.saveInvoices(merged);
              setInvoices(merged);
            }
          }
        }
      } catch {
        // Ignore on static hosting
      }

      const finalList = storage.getInvoices();
      if (finalList.length > 0) {
        fetch('/api/invoices/bulk-publish', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ invoices: finalList }),
        }).catch(() => {});
      }
    };

    syncDiskAndLocal();

    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setIsCloudConnected(!!user && !!user.emailVerified);
      if (user && user.emailVerified) {
        fullTwoWayGoogleCloudSync({
          invoices: storage.getInvoices(),
          purchaseInvoices: storage.getPurchaseInvoices(),
          customers: storage.getCustomers(),
          suppliers: storage.getSuppliers(),
          products: storage.getProducts(),
          company: storage.getCompany(),
        })
          .then((res) => {
            if (res.success) {
              storage.saveInvoices(res.invoices);
              storage.savePurchaseInvoices(res.purchaseInvoices);
              storage.saveCustomers(res.customers);
              storage.saveSuppliers(res.suppliers);
              storage.saveProducts(res.products);
              if (res.company) {
                storage.saveCompany(res.company, {
                  skipCloudSync: true,
                  preserveTimestamp: true,
                });
              }
              refreshData();
            }
          })
          .catch(() => {});
      }
    });

    return () => unsubscribe();
  }, []);

  // Fetch invoice from local server cache if external customer opened link on their device
  useEffect(() => {
    if (!isCustomerPublicMode) return;
    const params = new URLSearchParams(window.location.search);

    // 1. Try decoding embedded snapshot if present (zero server reliance)
    const encodedDoc = params.get('d') || params.get('data') || params.get('doc');
    if (encodedDoc) {
      try {
        const jsonStr = decodeURIComponent(escape(atob(encodedDoc)));
        const parsed = JSON.parse(jsonStr);
        if (parsed && (parsed.invoiceNumber || parsed.id)) {
          setPublicViewInvoice(parsed as Invoice);
          return;
        }
      } catch (e) {
        console.warn('Could not decode embedded invoice param:', e);
      }
    }

    // 2. Fetch from server cache endpoint
    const target = params.get('inv') || params.get('invoice') || params.get('id') || params.get('invoiceId');
    if (target && !publicViewInvoice) {
      fetch(`/api/invoices/${encodeURIComponent(target)}`)
        .then((res) => res.json())
        .then((data) => {
          if (data?.invoice) {
            setPublicViewInvoice(data.invoice);
          } else {
            setCustomerLookupFailed(true);
          }
        })
        .catch(() => {
          setCustomerLookupFailed(true);
        });
    } else if (!target) {
      setCustomerLookupFailed(true);
    }
  }, [isCustomerPublicMode, publicViewInvoice]);

  // Sync HTML dir and lang
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    localStorage.setItem(LANG_STORAGE_KEY, lang);
  }, [lang]);

  const handleToggleLanguage = (nextLang: Language) => {
    setLang(nextLang);
  };

  const refreshData = () => {
    const latestInvoices = storage.getInvoices();
    setInvoices(latestInvoices);
    setPurchaseInvoices(storage.getPurchaseInvoices());
    setCompany(storage.getCompany());
    setCurrentInvoice((prev) => {
      if (!prev) return prev;
      return latestInvoices.find((i) => i.id === prev.id) || prev;
    });
  };

  // Nav Handlers - Sales
  const handleNewInvoice = () => {
    setEditingInvoice(null);
    setActiveTab('CREATE_INVOICE');
  };

  const handleEditInvoice = (inv: Invoice) => {
    setEditingInvoice(inv);
    setActiveTab('CREATE_INVOICE');
  };

  const handleViewInvoice = (inv: Invoice) => {
    setCurrentInvoice(inv);
    setActiveTab('VIEW_INVOICE');
  };

  const handleOpenPrintPreview = (inv: Invoice) => {
    setPrintPreviewInvoice(inv);
  };

  const handleClosePrintPreview = () => {
    setPrintPreviewInvoice(null);
  };

  const handleDuplicateInvoice = (inv: Invoice) => {
    const nextNumber = storage.getNextInvoiceNumber(company.invoicePrefix || 'INV-2026-');
    const duplicated: Invoice = {
      ...inv,
      id: 'inv_' + Date.now(),
      invoiceNumber: nextNumber,
      issueDate: new Date().toISOString().split('T')[0],
      issueTime: new Date().toTimeString().split(' ')[0],
      status: 'DRAFT',
      paymentStatus: 'UNPAID',
      amountPaid: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setEditingInvoice(duplicated);
    setActiveTab('CREATE_INVOICE');
  };

  const handleSaveInvoiceSuccess = (saved: Invoice) => {
    refreshData();
    setCurrentInvoice(saved);
    setActiveTab('VIEW_INVOICE');
  };

  const handlePreviewFromEditor = (draft: Invoice) => {
    setCurrentInvoice(draft);
    setActiveTab('VIEW_INVOICE');
  };

  const handleDeleteInvoice = (inv: Invoice) => {
    storage.deleteInvoice(inv.id);
    refreshData();
    const remaining = storage.getInvoices();
    setCurrentInvoice(remaining.length > 0 ? remaining[0] : null);
    if (activeTab === 'VIEW_INVOICE' || activeTab === 'CREATE_INVOICE') {
      setActiveTab('INVOICE_HISTORY');
    }
  };

  // Nav Handlers - Purchases
  const handleNewPurchaseInvoice = () => {
    setEditingPurchaseInvoice(null);
    setActiveTab('CREATE_PURCHASE_INVOICE');
  };

  const handleEditPurchaseInvoice = (inv: PurchaseInvoice) => {
    setEditingPurchaseInvoice(inv);
    setActiveTab('CREATE_PURCHASE_INVOICE');
  };

  const handleViewPurchaseInvoice = (inv: PurchaseInvoice) => {
    setCurrentPurchaseInvoice(inv);
    setActiveTab('VIEW_PURCHASE_INVOICE');
  };

  const handleDuplicatePurchaseInvoice = (inv: PurchaseInvoice) => {
    const nextNum = storage.getNextPurchaseInvoiceNumber();
    const duplicated: PurchaseInvoice = {
      ...inv,
      id: 'pinv_' + Date.now(),
      invoiceNumber: nextNum,
      supplierInvoiceNumber: '',
      issueDate: new Date().toISOString().split('T')[0],
      status: 'DRAFT',
      amountPaid: 0,
      remainingBalance: inv.grandTotal,
      payments: [],
      paymentStatus: 'UNPAID',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setEditingPurchaseInvoice(duplicated);
    setActiveTab('CREATE_PURCHASE_INVOICE');
  };

  const handleSavePurchaseInvoiceSuccess = (saved: PurchaseInvoice) => {
    refreshData();
    setCurrentPurchaseInvoice(saved);
    setActiveTab('VIEW_PURCHASE_INVOICE');
  };

  const handlePreviewFromPurchaseEditor = (draft: PurchaseInvoice) => {
    setCurrentPurchaseInvoice(draft);
    setActiveTab('VIEW_PURCHASE_INVOICE');
  };

  const handleSupplierSelectForPurchase = (supplierId: string) => {
    const suppliers = storage.getSuppliers();
    const found = suppliers.find((s) => s.id === supplierId);
    if (found) {
      const nextNum = storage.getNextPurchaseInvoiceNumber();
      const newPurchase: Partial<PurchaseInvoice> = {
        invoiceNumber: nextNum,
        supplier: found,
        items: [],
      };
      setEditingPurchaseInvoice(newPurchase as PurchaseInvoice);
      setActiveTab('CREATE_PURCHASE_INVOICE');
    }
  };

  const handleCustomerSelectForInvoice = (cust: Customer) => {
    const nextNumber = storage.getNextInvoiceNumber(company.invoicePrefix || 'INV-2026-');
    const newInv: Partial<Invoice> = {
      invoiceNumber: nextNumber,
      customer: cust,
      items: [],
    };
    setEditingInvoice(newInv as Invoice);
    setActiveTab('CREATE_INVOICE');
  };

  const handleLoadVatTestCase = (testItems: InvoiceItem[], mode: PricingMode, notes: string) => {
    const custs = storage.getCustomers();
    const nextNumber = storage.getNextInvoiceNumber(company.invoicePrefix || 'INV-2026-');
    const testInv: Partial<Invoice> = {
      id: 'test_inv_' + Date.now(),
      invoiceNumber: nextNumber,
      customer: custs[0],
      pricingMode: mode,
      items: testItems,
      notesAr: notes,
    };
    setEditingInvoice(testInv as Invoice);
    setActiveTab('CREATE_INVOICE');
  };

  if (isCustomerPublicMode) {
    if (publicViewInvoice) {
      return (
        <CustomerInvoiceView
          invoice={publicViewInvoice}
          lang={lang}
          onExitToPortal={() => {
            window.history.pushState({}, '', window.location.pathname);
            setIsCustomerPublicMode(false);
            setActiveTab('DASHBOARD');
          }}
        />
      );
    }

    if (customerLookupFailed) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4 font-sans" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
          <div className="bg-white p-6 sm:p-8 rounded-2xl border border-slate-200 shadow-md text-center max-w-md w-full space-y-4">
            <div className="w-12 h-12 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center mx-auto text-xl font-bold">
              📄
            </div>
            <h3 className="font-extrabold text-slate-900 text-base">
              {lang === 'ar' ? 'تعذر العثور على الفاتورة عبر هذا الرابط' : 'Invoice Not Found'}
            </h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              {lang === 'ar'
                ? 'يرجى التأكد من صحة رقم الفاتورة أو إدخال رقم الفاتورة للبحث عنها في نظام مركز الملك للدهانات:'
                : 'Please verify your invoice number or enter it below to search:'}
            </p>

            <div className="flex gap-2">
              <input
                type="text"
                placeholder={lang === 'ar' ? 'مثال: INV-2026-0001' : 'e.g. INV-2026-0001'}
                value={manualInvoiceInput}
                onChange={(e) => setManualInvoiceInput(e.target.value)}
                className="flex-1 px-3 py-2 text-xs font-mono border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 uppercase"
                dir="ltr"
              />
              <button
                type="button"
                onClick={() => {
                  if (!manualInvoiceInput.trim()) return;
                  setManualLookupError(null);
                  const target = manualInvoiceInput.trim();
                  const list = storage.getInvoices();
                  const found = list.find((i) => i.invoiceNumber.toLowerCase() === target.toLowerCase() || i.id === target);
                  if (found) {
                    setPublicViewInvoice(found);
                    setCustomerLookupFailed(false);
                    return;
                  }
                  fetch(`/api/invoices/${encodeURIComponent(target)}`)
                    .then((res) => res.json())
                    .then((data) => {
                      if (data?.invoice) {
                        setPublicViewInvoice(data.invoice);
                        setCustomerLookupFailed(false);
                      } else {
                        setManualLookupError(lang === 'ar' ? 'لم يتم العثور على الفاتورة' : 'Invoice not found');
                      }
                    })
                    .catch(() => {
                      setManualLookupError(lang === 'ar' ? 'لم يتم العثور على الفاتورة' : 'Invoice not found');
                    });
                }}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl transition"
              >
                {lang === 'ar' ? 'بحث' : 'Search'}
              </button>
            </div>
            {manualLookupError && (
              <p className="text-xs font-semibold text-rose-600">{manualLookupError}</p>
            )}

            <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
              <span className="text-slate-400">مركز الملك للدهانات</span>
              <button
                type="button"
                onClick={() => {
                  window.history.pushState({}, '', window.location.pathname);
                  setIsCustomerPublicMode(false);
                  setActiveTab('DASHBOARD');
                }}
                className="text-blue-600 hover:underline font-medium"
              >
                {lang === 'ar' ? 'لوحة الإدارة' : 'Admin Portal'}
              </button>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4 font-sans" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
        <div className="bg-white p-8 rounded-2xl border border-slate-200 shadow-md text-center max-w-sm w-full space-y-4">
          <div className="w-12 h-12 border-3 border-[#25D366] border-t-transparent rounded-full animate-spin mx-auto" />
          <h3 className="font-bold text-slate-800 text-sm">
            {lang === 'ar' ? 'جاري فتح الفاتورة الضريبية...' : 'Loading Tax Invoice...'}
          </h3>
          <p className="text-xs text-slate-500">
            {lang === 'ar' ? 'يتم جلب بيانات الفاتورة المعتمدة من مركز الملك للدهانات عبر الرابط' : 'Fetching verified invoice from King Paints Center'}
          </p>
          <button
            type="button"
            onClick={() => {
              window.history.pushState({}, '', window.location.pathname);
              setIsCustomerPublicMode(false);
            }}
            className="text-xs text-blue-600 hover:underline pt-2 inline-block"
          >
            {lang === 'ar' ? 'الانتقال إلى لوحة التحكم' : 'Go to Portal'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col pb-20 lg:pb-8 font-sans">
      {/* PWA Mobile Installation Prompt Banner */}
      <PwaInstallBanner
        lang={lang}
        forceOpenModal={isInstallModalOpen}
        onCloseModal={() => setIsInstallModalOpen(false)}
      />

      {/* Navigation Bar */}
      <Navbar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        company={company}
        onOpenVatTests={() => setIsVatTestOpen(true)}
        onOpenGoogleCloud={() => setIsGoogleCloudModalOpen(true)}
        isCloudConnected={isCloudConnected}
        lang={lang}
        onToggleLanguage={handleToggleLanguage}
        onOpenInstallModal={() => setIsInstallModalOpen(true)}
        onOpenPlayStoreModal={() => setIsPlayStoreModalOpen(true)}
      />

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-3 sm:p-6 lg:p-8">
        {activeTab === 'DASHBOARD' && (
          <Dashboard
            invoices={invoices}
            onNewInvoice={handleNewInvoice}
            onViewInvoice={handleViewInvoice}
            onEditInvoice={handleEditInvoice}
            onDeleteInvoice={handleDeleteInvoice}
            onOpenVatTests={() => setIsVatTestOpen(true)}
            onOpenGoogleCloud={() => setIsGoogleCloudModalOpen(true)}
            isCloudConnected={isCloudConnected}
            lang={lang}
            onPrintInvoice={handleOpenPrintPreview}
            onNewPurchaseInvoice={handleNewPurchaseInvoice}
            onViewPurchaseInvoice={handleViewPurchaseInvoice}
            onManageSuppliers={() => setActiveTab('SUPPLIERS')}
            onOpenReports={() => setActiveTab('REPORTS')}
            onOpenInstallModal={() => setIsInstallModalOpen(true)}
            onOpenPlayStoreModal={() => setIsPlayStoreModalOpen(true)}
            onOpenSalesHistory={() => setActiveTab('INVOICE_HISTORY')}
          />
        )}

        {/* ================= SALES TABS ================= */}
        {activeTab === 'CREATE_INVOICE' && (
          <InvoiceEditor
            initialInvoice={editingInvoice}
            onSaveSuccess={handleSaveInvoiceSuccess}
            onCancel={() => setActiveTab('INVOICE_HISTORY')}
            onPreview={handlePreviewFromEditor}
            onPrintPreview={handleOpenPrintPreview}
            onDelete={handleDeleteInvoice}
            lang={lang}
          />
        )}

        {activeTab === 'VIEW_INVOICE' && (
          currentInvoice ? (
            <InvoicePreview
              invoice={currentInvoice}
              onEdit={() => handleEditInvoice(currentInvoice)}
              onDelete={() => handleDeleteInvoice(currentInvoice)}
              lang={lang}
              onPrint={() => handleOpenPrintPreview(currentInvoice)}
            />
          ) : (
            <div className="bg-white p-12 text-center rounded-2xl border border-slate-200 shadow-xs max-w-md mx-auto my-8">
              <h3 className="font-bold text-slate-800 text-base mb-2">
                {lang === 'ar' ? 'لا توجد فاتورة مبيعات محددة للعرض' : 'No Sales Invoice Selected'}
              </h3>
              <p className="text-xs text-slate-500 mb-4">
                {lang === 'ar'
                  ? 'قم بإنشاء فاتورة مبيعات جديدة للبدء في المعاينة والطباعة.'
                  : 'Create a new invoice to preview, print or download.'}
              </p>
              <button
                type="button"
                onClick={handleNewInvoice}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition shadow-xs"
              >
                {lang === 'ar' ? '+ إنشاء فاتورة مبيعات جديدة' : '+ Create Sales Invoice'}
              </button>
            </div>
          )
        )}

        {activeTab === 'INVOICE_HISTORY' && (
          <InvoiceHistory
            invoices={invoices}
            onRefresh={refreshData}
            onViewInvoice={handleViewInvoice}
            onEditInvoice={handleEditInvoice}
            onDuplicateInvoice={handleDuplicateInvoice}
            onNewInvoice={handleNewInvoice}
            lang={lang}
            onPrintInvoice={handleOpenPrintPreview}
          />
        )}

        {activeTab === 'CUSTOMERS' && (
          <CustomerManager
            onCustomerSelectForInvoice={handleCustomerSelectForInvoice}
            lang={lang}
          />
        )}

        {/* ================= PURCHASE TABS ================= */}
        {activeTab === 'CREATE_PURCHASE_INVOICE' && (
          <PurchaseInvoiceEditor
            initialInvoice={editingPurchaseInvoice}
            onSaveSuccess={handleSavePurchaseInvoiceSuccess}
            onCancel={() => setActiveTab('PURCHASE_HISTORY')}
            onPreview={handlePreviewFromPurchaseEditor}
            lang={lang}
          />
        )}

        {activeTab === 'VIEW_PURCHASE_INVOICE' && (
          currentPurchaseInvoice ? (
            <PurchaseInvoicePreview
              invoice={currentPurchaseInvoice}
              onEdit={() => handleEditPurchaseInvoice(currentPurchaseInvoice)}
              onBack={() => setActiveTab('PURCHASE_HISTORY')}
              lang={lang}
            />
          ) : (
            <div className="bg-white p-12 text-center rounded-2xl border border-slate-200 shadow-xs max-w-md mx-auto my-8">
              <h3 className="font-bold text-slate-800 text-base mb-2">
                {lang === 'ar' ? 'لا توجد فاتورة مشتريات محددة للعرض' : 'No Purchase Invoice Selected'}
              </h3>
              <p className="text-xs text-slate-500 mb-4">
                {lang === 'ar'
                  ? 'قم بتسجيل فاتورة مشتريات جديدة من المورد للبدء في المعاينة والطباعة.'
                  : 'Record a new purchase invoice from supplier to preview and print.'}
              </p>
              <button
                type="button"
                onClick={handleNewPurchaseInvoice}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition shadow-xs"
              >
                {lang === 'ar' ? '+ تسجيل فاتورة مشتريات' : '+ New Purchase Invoice'}
              </button>
            </div>
          )
        )}

        {activeTab === 'PURCHASE_HISTORY' && (
          <PurchaseHistory
            onNewInvoice={handleNewPurchaseInvoice}
            onViewInvoice={handleViewPurchaseInvoice}
            onEditInvoice={handleEditPurchaseInvoice}
            lang={lang}
          />
        )}

        {activeTab === 'SUPPLIERS' && (
          <SupplierManager
            onNewPurchaseForSupplier={handleSupplierSelectForPurchase}
            lang={lang}
          />
        )}

        {/* ================= SHOP INVENTORY & ANALYTICS ================= */}
        {activeTab === 'PRODUCTS' && (
          <ProductManager
            lang={lang}
          />
        )}

        {activeTab === 'REPORTS' && (
          <ReportsView
            lang={lang}
          />
        )}

        {activeTab === 'COMPANY_SETTINGS' && (
          <CompanySettings
            onSaved={refreshData}
            lang={lang}
          />
        )}
      </main>

      {/* VAT 15% Calculation Test Suite Modal */}
      <VatTestCasesModal
        isOpen={isVatTestOpen}
        onClose={() => setIsVatTestOpen(false)}
        onLoadTestCase={handleLoadVatTestCase}
        lang={lang}
      />

      {/* Dedicated Invoice Print Preview Modal */}
      <PrintPreviewModal
        isOpen={!!printPreviewInvoice}
        invoice={printPreviewInvoice}
        onClose={handleClosePrintPreview}
        lang={lang}
        onEdit={(inv) => {
          handleClosePrintPreview();
          handleEditInvoice(inv);
        }}
      />

      {/* Google Cloud Firestore Database Management & Sync Modal */}
      <GoogleCloudSyncModal
        isOpen={isGoogleCloudModalOpen}
        onClose={() => setIsGoogleCloudModalOpen(false)}
        lang={lang}
        invoices={invoices}
        onDataSynced={() => {
          refreshData();
          const latest = storage.getInvoices();
          if (latest.length > 0 && !currentInvoice) {
            setCurrentInvoice(latest[0]);
          }
        }}
      />

      {/* Google Play Store Publishing Guide Modal */}
      <PlayStoreGuideModal
        isOpen={isPlayStoreModalOpen}
        onClose={() => setIsPlayStoreModalOpen(false)}
        lang={lang}
      />
    </div>
  );
}
