import React, { useState, useEffect, useCallback } from 'react';
import { Language } from '../utils/translations';
import { Invoice } from '../types';
import { storage } from '../utils/storage';
import { GOOGLE_CLOUD_PROJECT_ID } from '../utils/firebase';
import {
  GoogleCloudHealth,
  testGoogleCloudHealth,
  signInWithGoogleCloud,
  signOutGoogleCloud,
  fullTwoWayGoogleCloudSync,
  pushAllLocalToGoogleCloud,
} from '../utils/googleCloudSync';
import {
  Cloud,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  UploadCloud,
  DownloadCloud,
  ShieldCheck,
  X,
  LogIn,
  LogOut,
  Database,
} from 'lucide-react';

interface GoogleCloudSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  lang: Language;
  invoices: Invoice[];
  onDataSynced?: () => void;
}

export const GoogleCloudSyncModal: React.FC<GoogleCloudSyncModalProps> = ({
  isOpen,
  onClose,
  lang,
  invoices,
  onDataSynced,
}) => {
  const isRtl = lang === 'ar';
  const [health, setHealth] = useState<GoogleCloudHealth | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const checkHealth = useCallback(async () => {
    setIsChecking(true);
    try {
      const res = await testGoogleCloudHealth();
      setHealth(res);
    } catch (e: unknown) {
      setStatusMsg({
        type: 'error',
        text: e instanceof Error ? e.message : 'Connection check failed',
      });
    } finally {
      setIsChecking(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      checkHealth();
    }
  }, [isOpen, checkHealth]);

  if (!isOpen) return null;

  const runTwoWaySync = async () => {
    setIsSyncing(true);
    setStatusMsg(null);
    try {
      const result = await fullTwoWayGoogleCloudSync({
        invoices: storage.getInvoices(),
        purchaseInvoices: storage.getPurchaseInvoices(),
        customers: storage.getCustomers(),
        suppliers: storage.getSuppliers(),
        products: storage.getProducts(),
        company: storage.getCompany(),
      });

      if (result.success) {
        storage.saveInvoices(result.invoices);
        storage.savePurchaseInvoices(result.purchaseInvoices);
        storage.saveCustomers(result.customers);
        storage.saveSuppliers(result.suppliers);
        storage.saveProducts(result.products);
        if (result.company) storage.saveCompany(result.company);
        if (onDataSynced) onDataSynced();
        await checkHealth();

        setStatusMsg({
          type: 'success',
          text: isRtl
            ? `تمت المزامنة مع Google Cloud بنجاح! (تم رفع ${result.pushedCount} سجل، واستعادة ${result.pulledCount} سجل)`
            : `Synced with Google Cloud Firestore! (Pushed ${result.pushedCount}, Pulled ${result.pulledCount})`,
        });
      } else {
        setStatusMsg({
          type: 'error',
          text: result.error || (isRtl ? 'تعذرت المزامنة' : 'Sync failed'),
        });
      }
    } catch (e: unknown) {
      setStatusMsg({
        type: 'error',
        text: e instanceof Error ? e.message : 'Sync error',
      });
    } finally {
      setIsSyncing(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setIsSigningIn(true);
    setStatusMsg(null);
    try {
      await signInWithGoogleCloud();
      await runTwoWaySync();
    } catch (e: unknown) {
      setStatusMsg({
        type: 'error',
        text: e instanceof Error ? e.message : (isRtl ? 'فشل تسجيل الدخول بحساب Google' : 'Google Sign-In failed'),
      });
    } finally {
      setIsSigningIn(false);
    }
  };

  const handlePushAll = async () => {
    setIsSyncing(true);
    setStatusMsg(null);
    try {
      const res = await pushAllLocalToGoogleCloud({
        invoices: storage.getInvoices(),
        purchaseInvoices: storage.getPurchaseInvoices(),
        customers: storage.getCustomers(),
        suppliers: storage.getSuppliers(),
        products: storage.getProducts(),
        company: storage.getCompany(),
      });
      if (res.success) {
        await checkHealth();
        setStatusMsg({
          type: 'success',
          text: isRtl
            ? `تم حفظ ورفع ${res.syncedCount} سجل (فواتير وعملاء وموردين ومنتجات) إلى Google Cloud بأمان!`
            : `Saved ${res.syncedCount} records to Google Cloud Firestore!`,
        });
      } else {
        setStatusMsg({
          type: 'error',
          text: res.error || (isRtl ? 'فشل الحفظ السحابي' : 'Push failed'),
        });
      }
    } catch (e: unknown) {
      setStatusMsg({
        type: 'error',
        text: e instanceof Error ? e.message : 'Error uploading to Google Cloud',
      });
    } finally {
      setIsSyncing(false);
    }
  };

  const handleSignOut = async () => {
    await signOutGoogleCloud();
    setStatusMsg(null);
    await checkHealth();
  };

  const isConnected = !!health?.authenticated && !!health?.connected;

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      dir={isRtl ? 'rtl' : 'ltr'}
    >
      <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="bg-gradient-to-r from-blue-900 via-indigo-900 to-slate-900 text-white px-6 py-5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-blue-500/20 border border-blue-400/30 flex items-center justify-center text-blue-300">
              <Cloud className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg font-black tracking-tight">
                  {isRtl ? 'سحابة Google Cloud Firestore' : 'Google Cloud Firestore'}
                </h2>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1 border ${
                    isConnected
                      ? 'bg-emerald-400/20 text-emerald-300 border-emerald-400/30'
                      : 'bg-amber-400/20 text-amber-200 border-amber-400/30'
                  }`}
                >
                  <Database className="w-3 h-3" />
                  {isConnected
                    ? isRtl
                      ? 'متصل ومفعّل'
                      : 'Connected'
                    : isRtl
                    ? 'بانتظار ربط Google'
                    : 'Sign-In Required'}
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-0.5">
                {isRtl
                  ? 'تخزين وحفظ جميع الفواتير والعملاء والمشتريات على خوادم Google Cloud بدون حدود Supabase'
                  : 'Permanent Google Cloud database for sales, purchases, customers & products'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-white/10 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 text-sm">
          {statusMsg && (
            <div
              className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 text-xs font-semibold ${
                statusMsg.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}
            >
              <div className="flex items-center gap-2">
                {statusMsg.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                )}
                <span>{statusMsg.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setStatusMsg(null)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Auth & Connection Card */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-bold text-slate-500">
                  {isRtl ? 'حساب Google Cloud المرتبط:' : 'Connected Google Account:'}
                </div>
                {health?.authenticated ? (
                  <div className="flex items-center gap-2 mt-1">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                    <span className="font-bold text-slate-900 text-xs">{health.userEmail}</span>
                  </div>
                ) : (
                  <div className="text-xs font-semibold text-amber-700 mt-1">
                    {isRtl
                      ? 'سجّل الدخول بحسابك في Google لبدء الحفظ التلقائي على السحابة (بياناتك المحلية محفوظة بالكامل).'
                      : 'Sign in with your Google account to sync all local records to Google Cloud.'}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2">
                {!health?.authenticated ? (
                  <button
                    type="button"
                    onClick={handleGoogleSignIn}
                    disabled={isSigningIn}
                    className="px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition inline-flex items-center gap-1.5 shadow-xs disabled:opacity-60"
                  >
                    <LogIn className="w-4 h-4" />
                    <span>
                      {isSigningIn
                        ? isRtl
                          ? 'جاري تسجيل الدخول...'
                          : 'Signing in...'
                        : isRtl
                        ? 'تسجيل الدخول بـ Google'
                        : 'Sign in with Google'}
                    </span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={checkHealth}
                      disabled={isChecking}
                      className="px-3 py-1.5 text-xs font-bold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg inline-flex items-center gap-1.5"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isChecking ? 'animate-spin text-blue-600' : ''}`} />
                      <span>{isRtl ? 'فحص' : 'Check'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleSignOut}
                      className="px-3 py-1.5 text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg inline-flex items-center gap-1.5"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>{isRtl ? 'خروج' : 'Sign Out'}</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Cloud Record Counts */}
            {health?.authenticated && (
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-2 border-t border-slate-200 text-center text-xs">
                <div className="bg-white p-2 rounded-lg border border-slate-200">
                  <div className="text-[10px] text-slate-500">{isRtl ? 'فواتير المبيعات' : 'Sales'}</div>
                  <div className="font-mono font-black text-blue-700 text-sm">{health.cloudCounts.invoices}</div>
                </div>
                <div className="bg-white p-2 rounded-lg border border-slate-200">
                  <div className="text-[10px] text-slate-500">{isRtl ? 'فواتير الشراء' : 'Purchases'}</div>
                  <div className="font-mono font-black text-emerald-700 text-sm">{health.cloudCounts.purchaseInvoices}</div>
                </div>
                <div className="bg-white p-2 rounded-lg border border-slate-200">
                  <div className="text-[10px] text-slate-500">{isRtl ? 'العملاء' : 'Customers'}</div>
                  <div className="font-mono font-black text-slate-800 text-sm">{health.cloudCounts.customers}</div>
                </div>
                <div className="bg-white p-2 rounded-lg border border-slate-200">
                  <div className="text-[10px] text-slate-500">{isRtl ? 'الموردون' : 'Suppliers'}</div>
                  <div className="font-mono font-black text-slate-800 text-sm">{health.cloudCounts.suppliers}</div>
                </div>
                <div className="bg-white p-2 rounded-lg border border-slate-200">
                  <div className="text-[10px] text-slate-500">{isRtl ? 'الأصناف' : 'Products'}</div>
                  <div className="font-mono font-black text-slate-800 text-sm">{health.cloudCounts.products}</div>
                </div>
              </div>
            )}
          </div>

          {/* Sync Actions */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="border border-slate-200 rounded-xl p-3.5 bg-white flex flex-col justify-between">
              <div>
                <div className="font-bold text-slate-900 text-xs flex items-center justify-between">
                  <span>{isRtl ? 'مزامنة شاملة (ذهاباً وإياباً)' : 'Full Two-Way Cloud Sync'}</span>
                  <span className="text-[10px] bg-blue-50 text-blue-700 font-bold px-2 py-0.5 rounded-full">
                    {invoices.length} {isRtl ? 'محلي' : 'local'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                  {isRtl
                    ? 'دمج جميع الفواتير والبيانات بين جهازك و Google Cloud بدون حذف أي سجل.'
                    : 'Safely merges all local and Google Cloud records without deleting any data.'}
                </p>
              </div>
              <button
                type="button"
                onClick={health?.authenticated ? runTwoWaySync : handleGoogleSignIn}
                disabled={isSyncing || isSigningIn}
                className="mt-3 w-full py-2 px-3 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-lg transition inline-flex items-center justify-center gap-1.5 shadow-xs"
              >
                <DownloadCloud className={`w-4 h-4 ${isSyncing ? 'animate-pulse' : ''}`} />
                <span>
                  {isSyncing
                    ? isRtl
                      ? 'جاري المزامنة...'
                      : 'Syncing...'
                    : isRtl
                    ? 'مزامنة شاملة مع Google Cloud'
                    : 'Sync Now with Google Cloud'}
                </span>
              </button>
            </div>

            <div className="border border-slate-200 rounded-xl p-3.5 bg-white flex flex-col justify-between">
              <div>
                <div className="font-bold text-slate-900 text-xs flex items-center justify-between">
                  <span>{isRtl ? 'نسخ احتياطي كامل للسحابة' : 'Backup All Local Data to Cloud'}</span>
                  <span className="text-[10px] bg-emerald-50 text-emerald-700 font-bold px-2 py-0.5 rounded-full">
                    Google Cloud
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                  {isRtl
                    ? 'رفع جميع المبيعات، المشتريات، العملاء، الموردين والمنتجات إلى Firestore.'
                    : 'Upload all local sales, purchases, customers, suppliers, and products.'}
                </p>
              </div>
              <button
                type="button"
                onClick={health?.authenticated ? handlePushAll : handleGoogleSignIn}
                disabled={isSyncing || isSigningIn}
                className="mt-3 w-full py-2 px-3 text-xs font-bold text-slate-800 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-lg transition inline-flex items-center justify-center gap-1.5"
              >
                <UploadCloud className={`w-4 h-4 ${isSyncing ? 'animate-bounce text-blue-600' : ''}`} />
                <span>{isRtl ? 'حفظ ورفع جميع البيانات الآن' : 'Upload All Data Now'}</span>
              </button>
            </div>
          </div>

          <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3 text-xs text-emerald-950 flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0" />
            <span>
              {isRtl
                ? 'تمت إزالة Supabase بالكامل ونقل التخزين السحابي إلى Google Cloud Firestore بشكل دائم وآمن.'
                : 'Supabase has been permanently removed. Cloud persistence now runs directly on Google Cloud Firestore.'}
            </span>
          </div>
        </div>

        {/* Footer */}
        <div className="bg-slate-50 border-t border-slate-200 px-6 py-3.5 flex items-center justify-between">
          <span className="text-[11px] text-slate-500 font-mono">
            Google Cloud Project: {GOOGLE_CLOUD_PROJECT_ID}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-xl transition shadow-xs"
          >
            {isRtl ? 'إغلاق' : 'Close'}
          </button>
        </div>
      </div>
    </div>
  );
};
