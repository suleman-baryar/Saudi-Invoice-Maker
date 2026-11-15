import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
  query,
  where,
  limit,
  serverTimestamp,
  Timestamp,
} from 'firebase/firestore';
import { signInWithPopup, signOut, User } from 'firebase/auth';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  GOOGLE_CLOUD_PROJECT_ID,
  GOOGLE_CLOUD_DATABASE_ID,
} from './firebase';
import {
  CompanyProfile,
  Customer,
  Invoice,
  Product,
  PurchaseInvoice,
  Supplier,
} from '../types';

export interface GoogleCloudHealth {
  connected: boolean;
  authenticated: boolean;
  emailVerified: boolean;
  userEmail: string | null;
  userName: string | null;
  userId: string | null;
  projectId: string;
  databaseId: string;
  cloudCounts: {
    invoices: number;
    purchaseInvoices: number;
    customers: number;
    suppliers: number;
    products: number;
  };
  error?: string;
  lastChecked: string;
}

export interface FullSyncResult {
  success: boolean;
  invoices: Invoice[];
  purchaseInvoices: PurchaseInvoice[];
  customers: Customer[];
  suppliers: Supplier[];
  products: Product[];
  company: CompanyProfile | null;
  pushedCount: number;
  pulledCount: number;
  error?: string;
}

export function sanitizeFirestoreId(rawId: string | undefined, fallbackPrefix: string): string {
  const cleaned = (rawId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128);
  if (cleaned.length >= 1) return cleaned;
  return `${fallbackPrefix}_${Date.now()}`.slice(0, 128);
}

function trunc(val: unknown, maxLen: number): string {
  if (val === undefined || val === null) return '';
  return String(val).slice(0, maxLen);
}

function optStr(val: unknown, maxLen: number): string | undefined {
  if (val === undefined || val === null) return undefined;
  const s = String(val);
  return s.slice(0, maxLen);
}

function num(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function stripUndefinedDeep<T>(input: T): T {
  if (Array.isArray(input)) {
    return input.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (input && typeof input === 'object' && !(input instanceof Timestamp)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return input;
}

function timestampToIso(val: unknown, fallback?: string): string {
  if (!val) return fallback || new Date().toISOString();
  if (typeof val === 'string') return val;
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof (val as { toDate?: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  return fallback || new Date().toISOString();
}

function getAuthenticatedOwner(): User | null {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return null;
  return user;
}

export async function signInWithGoogleCloud(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutGoogleCloud(): Promise<void> {
  await signOut(auth);
}

async function upsertOwnerDoc(
  collectionPath: string,
  docId: string,
  payloadBuilder: () => Record<string, unknown>
): Promise<void> {
  const docRef = doc(db, collectionPath, docId);
  const fullPath = `${collectionPath}/${docId}`;
  let existingCreatedAt: unknown = null;
  let isUpdate = false;

  try {
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      isUpdate = true;
      existingCreatedAt = snap.data()?.createdAt ?? null;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, fullPath);
  }

  const basePayload = stripUndefinedDeep(payloadBuilder());
  const finalPayload: Record<string, unknown> = {
    ...basePayload,
    createdAt: isUpdate && existingCreatedAt ? existingCreatedAt : serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(docRef, finalPayload);
  } catch (err) {
    handleFirestoreError(err, isUpdate ? OperationType.UPDATE : OperationType.CREATE, fullPath);
  }
}

async function deleteOwnerDoc(collectionPath: string, docId: string): Promise<boolean> {
  const user = getAuthenticatedOwner();
  if (!user) return false;
  const safeId = sanitizeFirestoreId(docId, 'doc');
  const fullPath = `${collectionPath}/${safeId}`;
  try {
    await deleteDoc(doc(db, collectionPath, safeId));
    return true;
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, fullPath);
  }
}

// ==========================================
// SERIALIZERS (Blueprint & Rules Strict)
// ==========================================

function buildCompanyPayload(company: CompanyProfile, uid: string): Record<string, unknown> {
  const safeId = sanitizeFirestoreId(company.id, 'comp_default_1');
  const payload: Record<string, unknown> = {
    id: safeId,
    ownerUid: uid,
    nameAr: trunc(company.nameAr || 'مركز المالك للدهانات', 300),
    nameEn: trunc(company.nameEn || 'Markaz Al Malki Paint', 300),
    vatNumber: trunc(company.vatNumber || '', 30),
    crNumber: trunc(company.crNumber || '', 30),
    phone: trunc(company.phone || '', 40),
    email: trunc(company.email || '', 160),
    buildingNo: trunc(company.buildingNo || '', 40),
    streetAr: trunc(company.streetAr || '', 200),
    streetEn: trunc(company.streetEn || '', 200),
    districtAr: trunc(company.districtAr || '', 200),
    districtEn: trunc(company.districtEn || '', 200),
    cityAr: trunc(company.cityAr || '', 120),
    cityEn: trunc(company.cityEn || '', 120),
    postalCode: trunc(company.postalCode || '', 30),
    countryAr: trunc(company.countryAr || '', 120),
    countryEn: trunc(company.countryEn || '', 120),
    logoUrl: trunc(company.logoUrl || '', 400000),
    bankName: trunc(company.bankName || '', 200),
    bankIban: trunc(company.bankIban || '', 80),
    footerNotesAr: trunc(company.footerNotesAr || '', 1000),
    footerNotesEn: trunc(company.footerNotesEn || '', 1000),
    defaultVatRate: num(company.defaultVatRate, 15),
    defaultPricingMode: company.defaultPricingMode === 'EXCLUSIVE' ? 'EXCLUSIVE' : 'INCLUSIVE',
    invoicePrefix: trunc(company.invoicePrefix || 'INV-2026-', 40),
    hidePhoneOnInvoice: Boolean(company.hidePhoneOnInvoice),
    enableInvoiceWatermark: Boolean(company.enableInvoiceWatermark),
    watermarkType:
      company.watermarkType === 'PAID' || company.watermarkType === 'DRAFT'
        ? company.watermarkType
        : 'AUTO',
  };
  if (company.whatsappBusinessName !== undefined) {
    payload.whatsappBusinessName = trunc(company.whatsappBusinessName, 200);
  }
  if (company.whatsappPhoneNumberId !== undefined) {
    payload.whatsappPhoneNumberId = trunc(company.whatsappPhoneNumberId, 100);
  }
  if (company.whatsappAccessToken !== undefined) {
    payload.whatsappAccessToken = trunc(company.whatsappAccessToken, 1000);
  }
  if (company.whatsappNoReplyMessage !== undefined) {
    payload.whatsappNoReplyMessage = trunc(company.whatsappNoReplyMessage, 1000);
  }
  return payload;
}

function buildCustomerPayload(customer: Customer, uid: string): Record<string, unknown> {
  const safeId = sanitizeFirestoreId(customer.id, 'cust');
  const payload: Record<string, unknown> = {
    id: safeId,
    ownerUid: uid,
    nameAr: trunc(customer.nameAr || 'عميل نقدي', 300),
    nameEn: trunc(customer.nameEn || '', 300),
    phone: trunc(customer.phone || '', 40),
  };
  if (customer.email !== undefined) payload.email = optStr(customer.email, 160);
  if (customer.vatNumber !== undefined) payload.vatNumber = optStr(customer.vatNumber, 30);
  if (customer.crNumber !== undefined) payload.crNumber = optStr(customer.crNumber, 30);
  if (customer.addressAr !== undefined) payload.addressAr = optStr(customer.addressAr, 400);
  if (customer.addressEn !== undefined) payload.addressEn = optStr(customer.addressEn, 400);
  if (customer.cityAr !== undefined) payload.cityAr = optStr(customer.cityAr, 120);
  if (customer.cityEn !== undefined) payload.cityEn = optStr(customer.cityEn, 120);
  if (customer.notes !== undefined) payload.notes = optStr(customer.notes, 1000);
  return payload;
}

function buildSupplierPayload(supplier: Supplier, uid: string): Record<string, unknown> {
  const safeId = sanitizeFirestoreId(supplier.id, 'sup');
  const payload: Record<string, unknown> = {
    id: safeId,
    ownerUid: uid,
    nameAr: trunc(supplier.nameAr || 'مورد', 300),
    nameEn: trunc(supplier.nameEn || '', 300),
    phone: trunc(supplier.phone || '', 40),
    openingBalance: num(supplier.openingBalance, 0),
    totalPurchases: num(supplier.totalPurchases, 0),
    totalPaid: num(supplier.totalPaid, 0),
    currentBalance: num(supplier.currentBalance, 0),
  };
  if (supplier.companyNameAr !== undefined) payload.companyNameAr = optStr(supplier.companyNameAr, 300);
  if (supplier.companyNameEn !== undefined) payload.companyNameEn = optStr(supplier.companyNameEn, 300);
  if (supplier.contactPerson !== undefined) payload.contactPerson = optStr(supplier.contactPerson, 200);
  if (supplier.email !== undefined) payload.email = optStr(supplier.email, 160);
  if (supplier.vatNumber !== undefined) payload.vatNumber = optStr(supplier.vatNumber, 30);
  if (supplier.crNumber !== undefined) payload.crNumber = optStr(supplier.crNumber, 30);
  if (supplier.addressAr !== undefined) payload.addressAr = optStr(supplier.addressAr, 400);
  if (supplier.addressEn !== undefined) payload.addressEn = optStr(supplier.addressEn, 400);
  if (supplier.cityAr !== undefined) payload.cityAr = optStr(supplier.cityAr, 120);
  if (supplier.cityEn !== undefined) payload.cityEn = optStr(supplier.cityEn, 120);
  if (supplier.notes !== undefined) payload.notes = optStr(supplier.notes, 1000);
  return payload;
}

function buildProductPayload(product: Product, uid: string): Record<string, unknown> {
  const safeId = sanitizeFirestoreId(product.id, 'prod');
  const payload: Record<string, unknown> = {
    id: safeId,
    ownerUid: uid,
    code: trunc(product.code || '', 80),
    nameAr: trunc(product.nameAr || '', 300),
    nameEn: trunc(product.nameEn || '', 300),
    unitPrice: num(product.unitPrice, 0),
    unitAr: trunc(product.unitAr || 'حبة', 60),
    unitEn: trunc(product.unitEn || 'Piece', 60),
    vatRate: num(product.vatRate, 15),
  };
  if (product.category !== undefined) payload.category = optStr(product.category, 120);
  return payload;
}

function buildSalesInvoicePayload(invoice: Invoice, uid: string): Record<string, unknown> {
  const safeId = sanitizeFirestoreId(invoice.id, 'inv');
  // Keep inline logo snapshot lightweight so invoice docs never approach Firestore's 1MB cap
  const safeCompanySnapshot = invoice.company
    ? {
        ...invoice.company,
        logoUrl:
          invoice.company.logoUrl && invoice.company.logoUrl.length <= 150000
            ? invoice.company.logoUrl
            : '',
      }
    : undefined;

  const payload: Record<string, unknown> = {
    id: safeId,
    ownerUid: uid,
    invoiceNumber: trunc(invoice.invoiceNumber || safeId, 80),
    issueDate: trunc(invoice.issueDate || new Date().toISOString().split('T')[0], 30),
    issueTime: trunc(invoice.issueTime || '12:00:00', 30),
    status:
      invoice.status === 'DRAFT' || invoice.status === 'CANCELLED'
        ? invoice.status
        : 'FINALIZED',
    pricingMode: invoice.pricingMode === 'EXCLUSIVE' ? 'EXCLUSIVE' : 'INCLUSIVE',
    items: Array.isArray(invoice.items) ? invoice.items.slice(0, 200) : [],
    subtotalBeforeVat: num(invoice.subtotalBeforeVat, 0),
    totalDiscount: num(invoice.totalDiscount, 0),
    taxableAmount: num(invoice.taxableAmount, 0),
    totalVat: num(invoice.totalVat, 0),
    grandTotal: num(invoice.grandTotal, 0),
    paymentMethod: invoice.paymentMethod || 'CASH',
    paymentStatus: invoice.paymentStatus || 'PAID',
    amountPaid: num(invoice.amountPaid, 0),
  };
  if (safeCompanySnapshot) payload.company = safeCompanySnapshot;
  if (invoice.customer) payload.customer = invoice.customer;
  if (invoice.deliveryAddressAr !== undefined) {
    payload.deliveryAddressAr = optStr(invoice.deliveryAddressAr, 400);
  }
  if (invoice.deliveryAddressEn !== undefined) {
    payload.deliveryAddressEn = optStr(invoice.deliveryAddressEn, 400);
  }
  if (invoice.notesAr !== undefined) payload.notesAr = optStr(invoice.notesAr, 2000);
  if (invoice.notesEn !== undefined) payload.notesEn = optStr(invoice.notesEn, 2000);
  if (invoice.termsAr !== undefined) payload.termsAr = optStr(invoice.termsAr, 2000);
  if (invoice.termsEn !== undefined) payload.termsEn = optStr(invoice.termsEn, 2000);
  if (invoice.zatcaQrBase64 !== undefined) payload.zatcaQrBase64 = optStr(invoice.zatcaQrBase64, 4000);
  return payload;
}

function buildPurchaseInvoicePayload(invoice: PurchaseInvoice, uid: string): Record<string, unknown> {
  const safeId = sanitizeFirestoreId(invoice.id, 'pinv');
  const payload: Record<string, unknown> = {
    id: safeId,
    ownerUid: uid,
    invoiceNumber: trunc(invoice.invoiceNumber || safeId, 80),
    issueDate: trunc(invoice.issueDate || new Date().toISOString().split('T')[0], 30),
    issueTime: trunc(invoice.issueTime || '12:00:00', 30),
    status:
      invoice.status === 'DRAFT' || invoice.status === 'CANCELLED'
        ? invoice.status
        : 'FINALIZED',
    pricingMode: invoice.pricingMode === 'INCLUSIVE' ? 'INCLUSIVE' : 'EXCLUSIVE',
    items: Array.isArray(invoice.items) ? invoice.items.slice(0, 200) : [],
    subtotalBeforeVat: num(invoice.subtotalBeforeVat, 0),
    totalDiscount: num(invoice.totalDiscount, 0),
    taxableAmount: num(invoice.taxableAmount, 0),
    totalVat: num(invoice.totalVat, 0),
    grandTotal: num(invoice.grandTotal, 0),
    paymentMethod: invoice.paymentMethod || 'CASH',
    paymentStatus: invoice.paymentStatus || 'PAID',
    amountPaid: num(invoice.amountPaid, 0),
    remainingBalance: num(invoice.remainingBalance, 0),
    payments: Array.isArray(invoice.payments) ? invoice.payments.slice(0, 200) : [],
  };
  if (invoice.supplier) payload.supplier = invoice.supplier;
  if (invoice.supplierInvoiceNumber !== undefined) {
    payload.supplierInvoiceNumber = optStr(invoice.supplierInvoiceNumber, 80);
  }
  if (invoice.purchaseOrderNumber !== undefined) {
    payload.purchaseOrderNumber = optStr(invoice.purchaseOrderNumber, 80);
  }
  if (invoice.dueDate !== undefined) payload.dueDate = optStr(invoice.dueDate, 30);
  if (invoice.notesAr !== undefined) payload.notesAr = optStr(invoice.notesAr, 2000);
  if (invoice.notesEn !== undefined) payload.notesEn = optStr(invoice.notesEn, 2000);
  if (invoice.internalReference !== undefined) {
    payload.internalReference = optStr(invoice.internalReference, 200);
  }
  if (invoice.cancellationReason !== undefined) {
    payload.cancellationReason = optStr(invoice.cancellationReason, 500);
  }
  if (invoice.cancelledAt !== undefined) payload.cancelledAt = optStr(invoice.cancelledAt, 60);
  return payload;
}

// ==========================================
// SINGLE RECORD SYNC MUTATIONS
// ==========================================

export async function syncCompanyToGoogleCloud(
  company: CompanyProfile
): Promise<{ success: boolean; skipped?: boolean; error?: string }> {
  const user = getAuthenticatedOwner();
  if (!user) return { success: false, skipped: true, error: 'Not signed in to Google Cloud' };
  const safeId = sanitizeFirestoreId(company.id, 'comp_default_1');
  await upsertOwnerDoc(`users/${user.uid}/company`, safeId, () => buildCompanyPayload(company, user.uid));
  return { success: true };
}

export async function syncCustomerToGoogleCloud(customer: Customer): Promise<void> {
  const user = getAuthenticatedOwner();
  if (!user) return;
  const safeId = sanitizeFirestoreId(customer.id, 'cust');
  await upsertOwnerDoc(`users/${user.uid}/customers`, safeId, () => buildCustomerPayload(customer, user.uid));
}

export async function deleteCustomerFromGoogleCloud(id: string): Promise<boolean> {
  const user = getAuthenticatedOwner();
  if (!user) return false;
  return deleteOwnerDoc(`users/${user.uid}/customers`, id);
}

export async function syncSupplierToGoogleCloud(supplier: Supplier): Promise<void> {
  const user = getAuthenticatedOwner();
  if (!user) return;
  const safeId = sanitizeFirestoreId(supplier.id, 'sup');
  await upsertOwnerDoc(`users/${user.uid}/suppliers`, safeId, () => buildSupplierPayload(supplier, user.uid));
}

export async function deleteSupplierFromGoogleCloud(id: string): Promise<boolean> {
  const user = getAuthenticatedOwner();
  if (!user) return false;
  return deleteOwnerDoc(`users/${user.uid}/suppliers`, id);
}

export async function syncProductToGoogleCloud(product: Product): Promise<void> {
  const user = getAuthenticatedOwner();
  if (!user) return;
  const safeId = sanitizeFirestoreId(product.id, 'prod');
  await upsertOwnerDoc(`users/${user.uid}/products`, safeId, () => buildProductPayload(product, user.uid));
}

export async function deleteProductFromGoogleCloud(id: string): Promise<boolean> {
  const user = getAuthenticatedOwner();
  if (!user) return false;
  return deleteOwnerDoc(`users/${user.uid}/products`, id);
}

export async function syncInvoiceToGoogleCloud(invoice: Invoice): Promise<{ success: boolean; error?: string }> {
  const user = getAuthenticatedOwner();
  if (!user) return { success: false, error: 'Not signed in to Google Cloud' };
  const safeId = sanitizeFirestoreId(invoice.id, 'inv');
  await upsertOwnerDoc(`users/${user.uid}/invoices`, safeId, () => buildSalesInvoicePayload(invoice, user.uid));
  return { success: true };
}

export async function deleteInvoiceFromGoogleCloud(id: string): Promise<boolean> {
  const user = getAuthenticatedOwner();
  if (!user) return false;
  return deleteOwnerDoc(`users/${user.uid}/invoices`, id);
}

export async function syncPurchaseInvoiceToGoogleCloud(invoice: PurchaseInvoice): Promise<void> {
  const user = getAuthenticatedOwner();
  if (!user) return;
  const safeId = sanitizeFirestoreId(invoice.id, 'pinv');
  await upsertOwnerDoc(`users/${user.uid}/purchaseInvoices`, safeId, () =>
    buildPurchaseInvoicePayload(invoice, user.uid)
  );
}

export async function deletePurchaseInvoiceFromGoogleCloud(id: string): Promise<boolean> {
  const user = getAuthenticatedOwner();
  if (!user) return false;
  return deleteOwnerDoc(`users/${user.uid}/purchaseInvoices`, id);
}

// ==========================================
// COLLECTION READERS & FULL TWO-WAY SYNC
// ==========================================

async function fetchCollectionDocs<T>(
  uid: string,
  colName: string,
  mapper: (data: Record<string, unknown>) => T
): Promise<T[]> {
  const path = `users/${uid}/${colName}`;
  try {
    const q = query(collection(db, path), where('ownerUid', '==', uid));
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapper(d.data() as Record<string, unknown>));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchAllFromGoogleCloud(localFallbackLogoUrl?: string): Promise<{
  invoices: Invoice[];
  purchaseInvoices: PurchaseInvoice[];
  customers: Customer[];
  suppliers: Supplier[];
  products: Product[];
  company: CompanyProfile | null;
}> {
  const user = getAuthenticatedOwner();
  if (!user) {
    return {
      invoices: [],
      purchaseInvoices: [],
      customers: [],
      suppliers: [],
      products: [],
      company: null,
    };
  }

  const [companies, customers, suppliers, products, invoices, purchaseInvoices] = await Promise.all([
    fetchCollectionDocs<CompanyProfile>(user.uid, 'company', (d) => ({
      ...(d as unknown as CompanyProfile),
      logoUrl: (d.logoUrl as string) || localFallbackLogoUrl || '',
      createdAt: timestampToIso(d.createdAt),
      updatedAt: timestampToIso(d.updatedAt),
    })),
    fetchCollectionDocs<Customer>(user.uid, 'customers', (d) => ({
      ...(d as unknown as Customer),
      createdAt: timestampToIso(d.createdAt),
    })),
    fetchCollectionDocs<Supplier>(user.uid, 'suppliers', (d) => ({
      ...(d as unknown as Supplier),
      createdAt: timestampToIso(d.createdAt),
      updatedAt: timestampToIso(d.updatedAt),
    })),
    fetchCollectionDocs<Product>(user.uid, 'products', (d) => ({
      ...(d as unknown as Product),
      createdAt: timestampToIso(d.createdAt),
    })),
    fetchCollectionDocs<Invoice>(user.uid, 'invoices', (d) => {
      const inv = d as unknown as Invoice;
      return {
        ...inv,
        items: Array.isArray(inv.items) ? inv.items : [],
        customer: inv.customer || {
          id: 'cust_unknown',
          nameAr: 'عميل نقدي',
          nameEn: 'Cash Customer',
          phone: '',
          createdAt: timestampToIso(d.createdAt),
        },
        company: inv.company
          ? {
              ...inv.company,
              logoUrl: inv.company.logoUrl || localFallbackLogoUrl || '',
            }
          : inv.company,
        createdAt: timestampToIso(d.createdAt),
        updatedAt: timestampToIso(d.updatedAt),
      };
    }),
    fetchCollectionDocs<PurchaseInvoice>(user.uid, 'purchaseInvoices', (d) => {
      const pinv = d as unknown as PurchaseInvoice;
      return {
        ...pinv,
        items: Array.isArray(pinv.items) ? pinv.items : [],
        payments: Array.isArray(pinv.payments) ? pinv.payments : [],
        createdAt: timestampToIso(d.createdAt),
        updatedAt: timestampToIso(d.updatedAt),
      };
    }),
  ]);

  invoices.sort(
    (a, b) =>
      new Date(b.issueDate || b.createdAt || 0).getTime() -
      new Date(a.issueDate || a.createdAt || 0).getTime()
  );
  purchaseInvoices.sort(
    (a, b) =>
      new Date(b.issueDate || b.createdAt || 0).getTime() -
      new Date(a.issueDate || a.createdAt || 0).getTime()
  );

  return {
    invoices,
    purchaseInvoices,
    customers,
    suppliers,
    products,
    company: companies.length > 0 ? companies[0] : null,
  };
}

function mergeListsById<T extends { id: string; updatedAt?: string; createdAt?: string }>(
  localList: T[],
  cloudList: T[]
): { merged: T[]; localOnly: T[]; cloudOnlyCount: number } {
  const map = new Map<string, T>();
  const cloudIds = new Set<string>();

  for (const cItem of cloudList) {
    cloudIds.add(cItem.id);
    map.set(cItem.id, cItem);
  }

  const localOnly: T[] = [];
  for (const lItem of localList) {
    if (!cloudIds.has(lItem.id)) {
      localOnly.push(lItem);
      map.set(lItem.id, lItem);
    } else {
      const cItem = map.get(lItem.id)!;
      const lTime = new Date(lItem.updatedAt || lItem.createdAt || 0).getTime();
      const cTime = new Date(cItem.updatedAt || cItem.createdAt || 0).getTime();
      if (lTime > cTime) {
        map.set(lItem.id, lItem);
        localOnly.push(lItem);
      }
    }
  }

  const localIdSet = new Set(localList.map((i) => i.id));
  const cloudOnlyCount = cloudList.filter((c) => !localIdSet.has(c.id)).length;

  return {
    merged: Array.from(map.values()),
    localOnly,
    cloudOnlyCount,
  };
}

export async function pushAllLocalToGoogleCloud(data: {
  invoices: Invoice[];
  purchaseInvoices: PurchaseInvoice[];
  customers: Customer[];
  suppliers: Supplier[];
  products: Product[];
  company: CompanyProfile;
}): Promise<{ success: boolean; syncedCount: number; error?: string }> {
  const user = getAuthenticatedOwner();
  if (!user) {
    return {
      success: false,
      syncedCount: 0,
      error: 'يرجى تسجيل الدخول بحساب Google Cloud أولاً / Please sign in with Google first',
    };
  }

  let count = 0;
  await syncCompanyToGoogleCloud(data.company);
  count++;

  for (const inv of data.invoices) {
    await syncInvoiceToGoogleCloud(inv);
    count++;
  }
  for (const pinv of data.purchaseInvoices) {
    await syncPurchaseInvoiceToGoogleCloud(pinv);
    count++;
  }
  for (const cust of data.customers) {
    await syncCustomerToGoogleCloud(cust);
    count++;
  }
  for (const sup of data.suppliers) {
    await syncSupplierToGoogleCloud(sup);
    count++;
  }
  for (const prod of data.products) {
    await syncProductToGoogleCloud(prod);
    count++;
  }

  return { success: true, syncedCount: count };
}

/**
 * Safely merges local records + Google Cloud Firestore records without ever deleting user data.
 * Any local-only records are automatically pushed to Google Cloud Firestore; any cloud-only records are brought locally.
 */
export async function fullTwoWayGoogleCloudSync(localData: {
  invoices: Invoice[];
  purchaseInvoices: PurchaseInvoice[];
  customers: Customer[];
  suppliers: Supplier[];
  products: Product[];
  company: CompanyProfile;
}): Promise<FullSyncResult> {
  const user = getAuthenticatedOwner();
  if (!user) {
    return {
      success: false,
      invoices: localData.invoices,
      purchaseInvoices: localData.purchaseInvoices,
      customers: localData.customers,
      suppliers: localData.suppliers,
      products: localData.products,
      company: localData.company,
      pushedCount: 0,
      pulledCount: 0,
      error: 'Not signed in',
    };
  }

  const cloud = await fetchAllFromGoogleCloud(localData.company.logoUrl);

  const invMerge = mergeListsById(localData.invoices, cloud.invoices);
  const pinvMerge = mergeListsById(localData.purchaseInvoices, cloud.purchaseInvoices);
  const custMerge = mergeListsById(localData.customers, cloud.customers);
  const supMerge = mergeListsById(localData.suppliers, cloud.suppliers);
  const prodMerge = mergeListsById(localData.products, cloud.products);

  let pushedCount = 0;
  for (const item of invMerge.localOnly) {
    await syncInvoiceToGoogleCloud(item);
    pushedCount++;
  }
  for (const item of pinvMerge.localOnly) {
    await syncPurchaseInvoiceToGoogleCloud(item);
    pushedCount++;
  }
  for (const item of custMerge.localOnly) {
    await syncCustomerToGoogleCloud(item);
    pushedCount++;
  }
  for (const item of supMerge.localOnly) {
    await syncSupplierToGoogleCloud(item);
    pushedCount++;
  }
  for (const item of prodMerge.localOnly) {
    await syncProductToGoogleCloud(item);
    pushedCount++;
  }

  let resolvedCompany: CompanyProfile = localData.company;
  if (!cloud.company) {
    await syncCompanyToGoogleCloud(localData.company);
    pushedCount++;
  } else {
    const localCompTime = new Date(localData.company.updatedAt || localData.company.createdAt || 0).getTime();
    const cloudCompTime = new Date(cloud.company.updatedAt || cloud.company.createdAt || 0).getTime();
    if (localCompTime > cloudCompTime) {
      await syncCompanyToGoogleCloud(localData.company);
      pushedCount++;
      resolvedCompany = localData.company;
    } else {
      resolvedCompany = cloud.company;
    }
  }

  invMerge.merged.sort(
    (a, b) =>
      new Date(b.issueDate || b.createdAt || 0).getTime() -
      new Date(a.issueDate || a.createdAt || 0).getTime()
  );
  pinvMerge.merged.sort(
    (a, b) =>
      new Date(b.issueDate || b.createdAt || 0).getTime() -
      new Date(a.issueDate || a.createdAt || 0).getTime()
  );

  const pulledCount =
    invMerge.cloudOnlyCount +
    pinvMerge.cloudOnlyCount +
    custMerge.cloudOnlyCount +
    supMerge.cloudOnlyCount +
    prodMerge.cloudOnlyCount;

  return {
    success: true,
    invoices: invMerge.merged,
    purchaseInvoices: pinvMerge.merged,
    customers: custMerge.merged,
    suppliers: supMerge.merged,
    products: prodMerge.merged,
    company: resolvedCompany,
    pushedCount,
    pulledCount,
  };
}

export async function testGoogleCloudHealth(): Promise<GoogleCloudHealth> {
  const user = auth.currentUser;
  const base: GoogleCloudHealth = {
    connected: false,
    authenticated: !!user,
    emailVerified: !!user?.emailVerified,
    userEmail: user?.email || null,
    userName: user?.displayName || null,
    userId: user?.uid || null,
    projectId: GOOGLE_CLOUD_PROJECT_ID,
    databaseId: GOOGLE_CLOUD_DATABASE_ID,
    cloudCounts: {
      invoices: 0,
      purchaseInvoices: 0,
      customers: 0,
      suppliers: 0,
      products: 0,
    },
    lastChecked: new Date().toISOString(),
  };

  if (!user || !user.emailVerified) {
    return base;
  }

  try {
    const countCol = async (colName: string) => {
      const path = `users/${user.uid}/${colName}`;
      try {
        const snap = await getDocs(query(collection(db, path), where('ownerUid', '==', user.uid)));
        return snap.size;
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    };

    // Quick connection check first
    await getDocs(query(collection(db, `users/${user.uid}/invoices`), where('ownerUid', '==', user.uid), limit(1)));

    const [invoices, purchaseInvoices, customers, suppliers, products] = await Promise.all([
      countCol('invoices'),
      countCol('purchaseInvoices'),
      countCol('customers'),
      countCol('suppliers'),
      countCol('products'),
    ]);

    base.connected = true;
    base.cloudCounts = { invoices, purchaseInvoices, customers, suppliers, products };
  } catch (err: unknown) {
    base.connected = false;
    base.error = err instanceof Error ? err.message : String(err);
  }

  return base;
}
