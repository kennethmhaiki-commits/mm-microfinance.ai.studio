import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertTriangle,
  BookUser,
  Briefcase,
  Building2,
  CheckCircle2,
  Edit3,
  LogOut,
  Mail,
  MapPin,
  MessageSquare,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  UploadCloud,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { CompanySettings, Customer } from '../types';
import { normalizeTzPhone } from '../utils/finance';
import {
  clearWorkspaceAccessToken,
  getWorkspaceAccessToken,
  googleWorkspaceDisconnect,
  googleWorkspaceSignIn,
  initWorkspaceAuth,
} from '../services/googleWorkspaceAuth';
import { WorkspaceAuthExpiredError } from '../services/googleSlidesApi';
import {
  ContactInputPayload,
  createGoogleContact,
  deleteGoogleContact,
  getMyPeopleProfile,
  GoogleContactItem,
  listDirectoryPeople,
  listGoogleContacts,
  listOtherContacts,
  MyPeopleProfile,
  searchGoogleContacts,
  updateGoogleContact,
} from '../services/googleContactsApi';

interface GoogleContactsViewProps {
  customers: Customer[];
  company: CompanySettings;
  onCreateCustomerFromContact: (
    customerData: Omit<Customer, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  ) => Promise<void>;
  onOpenCustomerMessaging: (customerId: string) => void;
  onOpenGmail: () => void;
}

type ContactTab = 'contacts' | 'other' | 'directory';

type PendingMutation =
  | { kind: 'create'; payload: ContactInputPayload }
  | {
      kind: 'update';
      resourceName: string;
      etag: string;
      displayName: string;
      payload: ContactInputPayload;
    }
  | { kind: 'delete'; contact: GoogleContactItem }
  | { kind: 'sync_customers'; customersToSync: Customer[] };

export const GoogleContactsView: React.FC<GoogleContactsViewProps> = ({
  customers,
  company,
  onCreateCustomerFromContact,
  onOpenCustomerMessaging,
  onOpenGmail,
}) => {
  const [accessToken, setAccessToken] = useState<string | null>(() => getWorkspaceAccessToken());
  const [workspaceUser, setWorkspaceUser] = useState<User | null>(null);
  const [needsAuth, setNeedsAuth] = useState<boolean>(() => !getWorkspaceAccessToken());
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const [myProfile, setMyProfile] = useState<MyPeopleProfile | null>(null);
  const [activeTab, setActiveTab] = useState<ContactTab>('contacts');
  const [contacts, setContacts] = useState<GoogleContactItem[]>([]);
  const [otherContacts, setOtherContacts] = useState<GoogleContactItem[]>([]);
  const [directoryPeople, setDirectoryPeople] = useState<GoogleContactItem[]>([]);
  const [directoryNotice, setDirectoryNotice] = useState('');
  const [loadingList, setLoadingList] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Form modal for Create/Edit Google Contact
  const [editingContact, setEditingContact] = useState<GoogleContactItem | null>(null);
  const [showContactFormModal, setShowContactFormModal] = useState(false);
  const [formGivenName, setFormGivenName] = useState('');
  const [formFamilyName, setFormFamilyName] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formStreet, setFormStreet] = useState('');
  const [formCity, setFormCity] = useState('');
  const [formOrganization, setFormOrganization] = useState('');
  const [formJobTitle, setFormJobTitle] = useState('');
  const [formNotes, setFormNotes] = useState('');

  // Import Google Contact -> MM Microfinance Customer Modal
  const [importTarget, setImportTarget] = useState<GoogleContactItem | null>(null);
  const [impFullName, setImpFullName] = useState('');
  const [impPhone, setImpPhone] = useState('');
  const [impEmail, setImpEmail] = useState('');
  const [impStreet, setImpStreet] = useState('');
  const [impDistrict, setImpDistrict] = useState(company.district || 'TANDAHIMBA');
  const [impOccupation, setImpOccupation] = useState('');
  const [impIdNumber, setImpIdNumber] = useState('');
  const [impWitnessName, setImpWitnessName] = useState('');
  const [impWitnessPhone, setImpWitnessPhone] = useState('');
  const [impCollateral, setImpCollateral] = useState('');
  const [savingImport, setSavingImport] = useState(false);

  // Sync MM Customers -> Google Contacts Picker
  const [showSyncPicker, setShowSyncPicker] = useState(false);
  const [selectedSyncCustomerIds, setSelectedSyncCustomerIds] = useState<string[]>([]);

  // Mandatory Confirmation Dialog for Google Contacts mutations
  const [pendingMutation, setPendingMutation] = useState<PendingMutation | null>(null);
  const [executingMutation, setExecutingMutation] = useState(false);
  const [notice, setNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const handleAuthExpired = useCallback(() => {
    clearWorkspaceAccessToken();
    setAccessToken(null);
    setNeedsAuth(true);
    setErrorMsg('Muda wa ruhusa ya Google Contacts umeisha. Tafadhali ingia tena na Google.');
  }, []);

  const loadAllContactsData = useCallback(
    async (tokenOverride?: string, qOverride?: string) => {
      const tok = tokenOverride || accessToken;
      if (!tok) return;
      setLoadingList(true);
      setErrorMsg('');
      try {
        const q = (qOverride ?? searchQuery).trim();
        const [profRes, contactsRes, otherRes, dirRes] = await Promise.allSettled([
          getMyPeopleProfile(tok),
          q ? searchGoogleContacts(tok, q) : listGoogleContacts(tok, 100),
          listOtherContacts(tok, 100),
          listDirectoryPeople(tok, q),
        ]);

        if (profRes.status === 'rejected' && profRes.reason instanceof WorkspaceAuthExpiredError) {
          handleAuthExpired();
          return;
        }
        if (
          contactsRes.status === 'rejected' &&
          contactsRes.reason instanceof WorkspaceAuthExpiredError
        ) {
          handleAuthExpired();
          return;
        }

        if (profRes.status === 'fulfilled') setMyProfile(profRes.value);
        if (contactsRes.status === 'fulfilled') {
          setContacts(contactsRes.value);
        } else {
          throw contactsRes.reason;
        }
        if (otherRes.status === 'fulfilled') {
          setOtherContacts(otherRes.value);
        }
        if (dirRes.status === 'fulfilled') {
          setDirectoryPeople(dirRes.value.items);
          setDirectoryNotice(dirRes.value.notice || '');
        }
      } catch (err) {
        if (err instanceof WorkspaceAuthExpiredError) {
          handleAuthExpired();
        } else {
          setErrorMsg(
            err instanceof Error ? err.message : 'Imeshindwa kupakia anwani kutoka Google Contacts.',
          );
        }
      } finally {
        setLoadingList(false);
      }
    },
    [accessToken, searchQuery, handleAuthExpired],
  );

  useEffect(() => {
    const unsub = initWorkspaceAuth(
      (user, token) => {
        setWorkspaceUser(user);
        setAccessToken(token);
        setNeedsAuth(false);
      },
      () => {
        setAccessToken(null);
        setNeedsAuth(true);
      },
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    if (accessToken) {
      void loadAllContactsData(accessToken, '');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken]);

  const handleGoogleLogin = async () => {
    setIsLoggingIn(true);
    setErrorMsg('');
    setNotice('');
    try {
      const { user, accessToken: freshToken } = await googleWorkspaceSignIn();
      setWorkspaceUser(user);
      setAccessToken(freshToken);
      setNeedsAuth(false);
      setNotice(`Google Contacts imeunganishwa kupitia ${user.email || 'akaunti yako ya Google'}.`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Imeshindwa kuingia kwa Google Workspace.',
      );
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleDisconnect = async () => {
    await googleWorkspaceDisconnect();
    setAccessToken(null);
    setWorkspaceUser(null);
    setMyProfile(null);
    setContacts([]);
    setOtherContacts([]);
    setDirectoryPeople([]);
    setNeedsAuth(true);
    setNotice('Umetoka kwenye akaunti ya Google Contacts.');
  };

  // Match Google contacts against MM Microfinance customers
  const customerLookup = useMemo(() => {
    const byPhone = new Map<string, Customer>();
    const byEmail = new Map<string, Customer>();
    for (const c of customers) {
      const pNorm = normalizeTzPhone(c.phone);
      if (pNorm.length >= 9) byPhone.set(pNorm, c);
      if (c.email && c.email.trim()) byEmail.set(c.email.trim().toLowerCase(), c);
    }
    return { byPhone, byEmail };
  }, [customers]);

  const findMatchedCustomer = useCallback(
    (contact: GoogleContactItem): Customer | undefined => {
      for (const phone of contact.phones) {
        const match = customerLookup.byPhone.get(normalizeTzPhone(phone));
        if (match) return match;
      }
      for (const email of contact.emails) {
        const match = customerLookup.byEmail.get(email.trim().toLowerCase());
        if (match) return match;
      }
      return undefined;
    },
    [customerLookup],
  );

  // Customers not yet saved in Google Contacts
  const unsyncedCustomers = useMemo(() => {
    const googlePhones = new Set<string>();
    const googleEmails = new Set<string>();
    for (const c of contacts) {
      c.phones.forEach((p) => {
        const norm = normalizeTzPhone(p);
        if (norm.length >= 9) googlePhones.add(norm);
      });
      c.emails.forEach((e) => googleEmails.add(e.trim().toLowerCase()));
    }
    return customers.filter((cust) => {
      const pNorm = normalizeTzPhone(cust.phone);
      const emailNorm = (cust.email || '').trim().toLowerCase();
      if (pNorm && googlePhones.has(pNorm)) return false;
      if (emailNorm && googleEmails.has(emailNorm)) return false;
      return true;
    });
  }, [customers, contacts]);

  const openCreateContactModal = () => {
    setEditingContact(null);
    setFormGivenName('');
    setFormFamilyName('');
    setFormPhone('');
    setFormEmail('');
    setFormStreet('');
    setFormCity(company.district || 'TANDAHIMBA');
    setFormOrganization('');
    setFormJobTitle('');
    setFormNotes('');
    setShowContactFormModal(true);
  };

  const openEditContactModal = (contact: GoogleContactItem) => {
    setEditingContact(contact);
    setFormGivenName(contact.givenName || contact.displayName);
    setFormFamilyName(contact.familyName || '');
    setFormPhone(contact.primaryPhone || '');
    setFormEmail(contact.primaryEmail || '');
    setFormStreet(contact.street || '');
    setFormCity(contact.city || '');
    setFormOrganization(contact.organization || '');
    setFormJobTitle(contact.jobTitle || '');
    setFormNotes(contact.notes || '');
    setShowContactFormModal(true);
  };

  const handleSubmitContactForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formGivenName.trim() || (!formPhone.trim() && !formEmail.trim())) {
      setErrorMsg('Tafadhali jaza jina la anwani na namba ya simu au barua pepe.');
      return;
    }
    const payload: ContactInputPayload = {
      givenName: formGivenName.trim(),
      familyName: formFamilyName.trim(),
      phone: formPhone.trim(),
      email: formEmail.trim(),
      street: formStreet.trim(),
      city: formCity.trim(),
      organization: formOrganization.trim(),
      jobTitle: formJobTitle.trim(),
      notes: formNotes.trim(),
    };
    setShowContactFormModal(false);
    if (editingContact) {
      setPendingMutation({
        kind: 'update',
        resourceName: editingContact.resourceName,
        etag: editingContact.etag,
        displayName: editingContact.displayName,
        payload,
      });
    } else {
      setPendingMutation({ kind: 'create', payload });
    }
  };

  const handleExecutePendingMutation = async () => {
    if (!pendingMutation || !accessToken) return;
    setExecutingMutation(true);
    setErrorMsg('');
    setNotice('');
    try {
      if (pendingMutation.kind === 'create') {
        const created = await createGoogleContact(accessToken, pendingMutation.payload);
        setNotice(`Anwani "${created.displayName}" imeongezwa kwenye Google Contacts.`);
      } else if (pendingMutation.kind === 'update') {
        const updated = await updateGoogleContact(
          accessToken,
          pendingMutation.resourceName,
          pendingMutation.etag,
          pendingMutation.payload,
        );
        setNotice(`Taarifa za "${updated.displayName}" zimeboreshwa kwenye Google Contacts.`);
      } else if (pendingMutation.kind === 'delete') {
        await deleteGoogleContact(accessToken, pendingMutation.contact.resourceName);
        setNotice(`Anwani "${pendingMutation.contact.displayName}" imefutwa kutoka Google Contacts.`);
      } else if (pendingMutation.kind === 'sync_customers') {
        let count = 0;
        for (const cust of pendingMutation.customersToSync) {
          const nameParts = cust.fullName.trim().split(/\s+/);
          const givenName = nameParts[0] || cust.fullName;
          const familyName = nameParts.slice(1).join(' ');
          await createGoogleContact(accessToken, {
            givenName,
            familyName,
            phone: cust.phone,
            email: cust.email || '',
            street: cust.street || '',
            city: cust.district || '',
            organization: company.companyName || 'MM-MICROFINANCE',
            jobTitle: cust.occupation || 'Mteja wa Mkopo',
            notes: [
              `Mteja wa ${company.companyName}`,
              cust.idNumber ? `NIDA: ${cust.idNumber}` : '',
              cust.witnessName ? `Mdhamini: ${cust.witnessName} (${cust.witnessPhone})` : '',
            ]
              .filter(Boolean)
              .join(' | '),
          });
          count += 1;
        }
        setShowSyncPicker(false);
        setSelectedSyncCustomerIds([]);
        setNotice(`Wateja ${count} wamehifadhiwa kwenye Google Contacts kikamilifu.`);
      }
      setPendingMutation(null);
      await loadAllContactsData(accessToken, searchQuery);
    } catch (err) {
      if (err instanceof WorkspaceAuthExpiredError) {
        setPendingMutation(null);
        handleAuthExpired();
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Operesheni ya Google Contacts imeshindikana.');
      }
    } finally {
      setExecutingMutation(false);
    }
  };

  const openImportCustomerModal = (contact: GoogleContactItem) => {
    setImportTarget(contact);
    setImpFullName(contact.displayName === 'Bila Jina' ? '' : contact.displayName);
    setImpPhone(contact.primaryPhone || '');
    setImpEmail(contact.primaryEmail || '');
    setImpStreet(contact.street || '');
    setImpDistrict(contact.city || company.district || 'TANDAHIMBA');
    setImpOccupation([contact.jobTitle, contact.organization].filter(Boolean).join(' - '));
    setImpIdNumber('');
    setImpWitnessName('');
    setImpWitnessPhone('');
    setImpCollateral('');
  };

  const handleConfirmImportCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!impFullName.trim() || !impPhone.trim() || !impWitnessName.trim() || !impWitnessPhone.trim()) {
      setErrorMsg('Tafadhali jaza Jina la Mteja, Simu, na taarifa za Mdhamini.');
      return;
    }
    setSavingImport(true);
    setErrorMsg('');
    try {
      await onCreateCustomerFromContact({
        fullName: impFullName.trim(),
        phone: impPhone.trim(),
        email: impEmail.trim() || undefined,
        idType: impIdNumber.trim() ? 'nida' : '',
        idNumber: impIdNumber.trim() || undefined,
        street: impStreet.trim() || '-',
        district: impDistrict.trim() || company.district || 'TANDAHIMBA',
        occupation: impOccupation.trim() || undefined,
        witnessName: impWitnessName.trim(),
        witnessPhone: impWitnessPhone.trim(),
        collateral: impCollateral.trim() || undefined,
      });
      setNotice(`"${impFullName.trim()}" amesajiliwa kama Mteja wa ${company.companyName}.`);
      setImportTarget(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Imeshindwa kumsajili mteja.');
    } finally {
      setSavingImport(false);
    }
  };

  const displayedList = useMemo(() => {
    const base =
      activeTab === 'contacts'
        ? contacts
        : activeTab === 'other'
          ? otherContacts
          : directoryPeople;
    if (activeTab === 'contacts' || !searchQuery.trim()) return base;
    const q = searchQuery.trim().toLowerCase();
    return base.filter(
      (c) =>
        c.displayName.toLowerCase().includes(q) ||
        c.primaryPhone.toLowerCase().includes(q) ||
        c.primaryEmail.toLowerCase().includes(q) ||
        c.organization.toLowerCase().includes(q),
    );
  }, [activeTab, contacts, otherContacts, directoryPeople, searchQuery]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            Google Contacts — Mawasiliano ya Wateja &amp; Wadhamini
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Tazama na tafuta anwani zako za Google, sajili anwani kuwa wateja wa mikopo, au hifadhi namba za wateja kwenye Google Contacts yako
          </p>
        </div>

        {!needsAuth && accessToken && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={openCreateContactModal}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Ongeza Anwani Mpya</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedSyncCustomerIds(unsyncedCustomers.slice(0, 10).map((c) => c.id));
                setShowSyncPicker(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-900 bg-emerald-50 border border-emerald-300 rounded-lg hover:bg-emerald-100 whitespace-nowrap"
            >
              <UploadCloud className="w-3.5 h-3.5 text-emerald-700" />
              <span>Hifadhi Wateja Kwenda Google ({unsyncedCustomers.length})</span>
            </button>
            <button
              type="button"
              onClick={() => void loadAllContactsData()}
              disabled={loadingList}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingList ? 'animate-spin' : ''}`} />
              <span>Onyesha Upya</span>
            </button>
            <button
              type="button"
              onClick={() => void handleDisconnect()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Ondoa Google</span>
            </button>
          </div>
        )}
      </div>

      {notice && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {errorMsg && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700">
          {errorMsg}
        </div>
      )}

      {/* Auth Gate */}
      {needsAuth || !accessToken ? (
        <section className="bg-white border border-slate-200 rounded-xl p-8 max-w-xl mx-auto text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center mx-auto">
            <BookUser className="w-6 h-6 text-emerald-700" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Unganisha Google Contacts Yako
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              Ingia na Google ili usome orodha yako ya mawasiliano, uwaongeze wateja wapya moja kwa moja kutoka Google Contacts, na uhifadhi namba za wateja wako wa mikopo kwa ruhusa yako.
            </p>
          </div>

          <div className="flex justify-center pt-1">
            <button
              type="button"
              disabled={isLoggingIn}
              onClick={() => void handleGoogleLogin()}
              className="gsi-material-button inline-flex items-center gap-3 px-5 py-2.5 bg-white border border-slate-300 rounded-md shadow-xs hover:bg-slate-50 text-sm font-medium text-slate-800 disabled:opacity-60 cursor-pointer"
            >
              <div className="gsi-material-button-state" />
              <div className="gsi-material-button-content-wrapper flex items-center gap-3">
                <div className="gsi-material-button-icon w-5 h-5 shrink-0">
                  <svg
                    version="1.1"
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 48 48"
                    className="block w-5 h-5"
                  >
                    <path
                      fill="#EA4335"
                      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                    />
                    <path
                      fill="#4285F4"
                      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                    />
                    <path
                      fill="#34A853"
                      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                    />
                    <path fill="none" d="M0 0h48v48H0z" />
                  </svg>
                </div>
                <span className="gsi-material-button-contents">
                  {isLoggingIn ? 'Inaunganisha...' : 'Sign in with Google'}
                </span>
                <span style={{ display: 'none' }}>Sign in with Google</span>
              </div>
            </button>
          </div>
        </section>
      ) : (
        <div className="space-y-4">
          {/* Connected Google Account Profile Banner */}
          {myProfile && (
            <section className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                {myProfile.photoUrl ? (
                  <img
                    src={myProfile.photoUrl}
                    alt={myProfile.displayName}
                    className="w-11 h-11 rounded-full object-cover border border-slate-200 shrink-0"
                  />
                ) : (
                  <div className="w-11 h-11 rounded-full bg-emerald-100 text-emerald-800 font-bold flex items-center justify-center shrink-0">
                    {myProfile.displayName.slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-sm font-bold text-slate-900 truncate">
                    {myProfile.displayName}
                  </div>
                  <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-0.5">
                    {myProfile.emails[0] && (
                      <span>{myProfile.emails[0]}</span>
                    )}
                    {myProfile.phones[0] && (
                      <span className="font-mono-num">{myProfile.phones[0]}</span>
                    )}
                    {(myProfile.jobTitle || myProfile.organization) && (
                      <span>
                        {[myProfile.jobTitle, myProfile.organization].filter(Boolean).join(' · ')}
                      </span>
                    )}
                    {myProfile.addresses[0] && <span>{myProfile.addresses[0]}</span>}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-4 text-xs">
                <div>
                  <div className="text-slate-500">Anwani Zangu</div>
                  <div className="font-mono-num font-bold text-slate-900">{contacts.length}</div>
                </div>
                <div>
                  <div className="text-slate-500">Anwani Nyingine</div>
                  <div className="font-mono-num font-bold text-slate-900">{otherContacts.length}</div>
                </div>
                <div>
                  <div className="text-slate-500">Wateja Wapya Kusawazisha</div>
                  <div className="font-mono-num font-bold text-emerald-700">
                    {unsyncedCustomers.length}
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* Source Tabs & Search */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setActiveTab('contacts')}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border whitespace-nowrap ${
                  activeTab === 'contacts'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                Anwani Zangu ({contacts.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('other')}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border whitespace-nowrap ${
                  activeTab === 'other'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                Anwani Nyingine ({otherContacts.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('directory')}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border whitespace-nowrap ${
                  activeTab === 'directory'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                Orodha ya Taasisi ({directoryPeople.length})
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void loadAllContactsData(accessToken, searchQuery);
              }}
              className="flex items-center gap-2 w-full sm:w-auto"
            >
              <div className="relative flex-1 sm:w-72">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Tafuta jina, simu, email..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
              <button
                type="submit"
                className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap"
              >
                Tafuta
              </button>
            </form>
          </div>

          {activeTab === 'directory' && directoryNotice && (
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-600">
              {directoryNotice}
            </div>
          )}

          {/* Contacts Grid / List */}
          {loadingList ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-xs text-slate-500">
              Inapakia mawasiliano kutoka Google Contacts...
            </div>
          ) : displayedList.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
              <Users className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-sm font-medium text-slate-700">
                Hakuna anwani zilizopatikana kwenye kichupo hiki
              </p>
              <p className="text-xs text-slate-500">
                Jaribu kubadilisha utafutaji au bofya &ldquo;Ongeza Anwani Mpya&rdquo; kuhifadhi mawasiliano yako.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {displayedList.map((contact) => {
                const matchedCustomer = findMatchedCustomer(contact);
                return (
                  <article
                    key={contact.resourceName}
                    className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between gap-3 hover:border-slate-300 transition-colors"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="flex items-center gap-2.5 min-w-0">
                          {contact.photoUrl ? (
                            <img
                              src={contact.photoUrl}
                              alt={contact.displayName}
                              className="w-10 h-10 rounded-full object-cover border border-slate-200 shrink-0"
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-full bg-slate-100 text-slate-700 font-bold text-sm flex items-center justify-center shrink-0">
                              {contact.displayName.slice(0, 1).toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <h3 className="text-sm font-bold text-slate-900 truncate">
                              {contact.displayName}
                            </h3>
                            {(contact.jobTitle || contact.organization) && (
                              <div className="text-[11px] text-slate-500 truncate flex items-center gap-1">
                                <Briefcase className="w-3 h-3 shrink-0" />
                                <span className="truncate">
                                  {[contact.jobTitle, contact.organization]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </span>
                              </div>
                            )}
                          </div>
                        </div>

                        {matchedCustomer && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 rounded shrink-0">
                            <UserCheck className="w-3 h-3" />
                            <span>Mteja</span>
                          </span>
                        )}
                      </div>

                      <div className="space-y-1 text-xs text-slate-700">
                        {contact.phones.length > 0 && (
                          <div className="flex items-center gap-1.5 font-mono-num">
                            <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span className="truncate">{contact.phones.join(', ')}</span>
                          </div>
                        )}
                        {contact.emails.length > 0 && (
                          <div className="flex items-center gap-1.5">
                            <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span className="truncate">{contact.emails.join(', ')}</span>
                          </div>
                        )}
                        {contact.formattedAddress && (
                          <div className="flex items-center gap-1.5 text-slate-600">
                            <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span className="truncate">{contact.formattedAddress}</span>
                          </div>
                        )}
                        {contact.notes && (
                          <div className="text-[11px] text-slate-500 line-clamp-2 pt-0.5">
                            {contact.notes}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-1.5">
                      {matchedCustomer ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenCustomerMessaging(matchedCustomer.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md hover:bg-emerald-100"
                          >
                            <MessageSquare className="w-3 h-3" />
                            <span>Ujumbe</span>
                          </button>
                          {matchedCustomer.email && (
                            <button
                              type="button"
                              onClick={onOpenGmail}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                            >
                              <Mail className="w-3 h-3" />
                              <span>Gmail</span>
                            </button>
                          )}
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openImportCustomerModal(contact)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800"
                        >
                          <UserPlus className="w-3 h-3" />
                          <span>Sajili kama Mteja</span>
                        </button>
                      )}

                      {contact.sourceKind === 'contacts' && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditContactModal(contact)}
                            title="Hariri anwani"
                            className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingMutation({ kind: 'delete', contact })}
                            title="Futa anwani"
                            className="p-1.5 text-red-600 hover:text-red-800 hover:bg-red-50 rounded-md"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Modal: Create or Edit Google Contact */}
      {showContactFormModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200">
              <h3 className="text-sm font-bold text-slate-900">
                {editingContact ? `Hariri Anwani: ${editingContact.displayName}` : 'Ongeza Anwani Mpya (Google Contacts)'}
              </h3>
              <button
                type="button"
                onClick={() => setShowContactFormModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitContactForm} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Jina la Kwanza *</label>
                  <input
                    type="text"
                    required
                    value={formGivenName}
                    onChange={(e) => setFormGivenName(e.target.value)}
                    placeholder="Juma"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Jina la Ukoo</label>
                  <input
                    type="text"
                    value={formFamilyName}
                    onChange={(e) => setFormFamilyName(e.target.value)}
                    placeholder="Mohamed"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Namba ya Simu *</label>
                  <input
                    type="tel"
                    value={formPhone}
                    onChange={(e) => setFormPhone(e.target.value)}
                    placeholder="0712345678"
                    className="w-full px-3 py-2 font-mono-num border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Barua Pepe (Email)</label>
                  <input
                    type="email"
                    value={formEmail}
                    onChange={(e) => setFormEmail(e.target.value)}
                    placeholder="jina@gmail.com"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Mtaa / Kijiji</label>
                  <input
                    type="text"
                    value={formStreet}
                    onChange={(e) => setFormStreet(e.target.value)}
                    placeholder="Mtaa wa Amani"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Wilaya / Mji</label>
                  <input
                    type="text"
                    value={formCity}
                    onChange={(e) => setFormCity(e.target.value)}
                    placeholder="Tandahimba"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Kampuni / Biashara</label>
                  <input
                    type="text"
                    value={formOrganization}
                    onChange={(e) => setFormOrganization(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Cheo / Kazi</label>
                  <input
                    type="text"
                    value={formJobTitle}
                    onChange={(e) => setFormJobTitle(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Maelezo / Kumbukumbu</label>
                <textarea
                  rows={2}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowContactFormModal(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  Ghairi
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800"
                >
                  {editingContact ? 'Endelea Kuhifadhi' : 'Endelea Kuongeza'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Import Google Contact as MM Microfinance Customer */}
      {importTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Sajili Kutoka Google Contacts Kuwa Mteja
                </h3>
                <p className="text-[11px] text-slate-500">
                  Kamilisha taarifa za anwani na mdhamini ili kumsajili kwenye mfumo wa mikopo
                </p>
              </div>
              <button
                type="button"
                onClick={() => setImportTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmImportCustomer} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">Jina Kamili *</label>
                  <input
                    type="text"
                    required
                    value={impFullName}
                    onChange={(e) => setImpFullName(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Namba ya Simu *</label>
                  <input
                    type="tel"
                    required
                    value={impPhone}
                    onChange={(e) => setImpPhone(e.target.value)}
                    className="w-full px-3 py-2 font-mono-num border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Barua Pepe</label>
                  <input
                    type="email"
                    value={impEmail}
                    onChange={(e) => setImpEmail(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Mtaa / Kijiji</label>
                  <input
                    type="text"
                    value={impStreet}
                    onChange={(e) => setImpStreet(e.target.value)}
                    placeholder="Mtaa wa Amani"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Wilaya</label>
                  <input
                    type="text"
                    value={impDistrict}
                    onChange={(e) => setImpDistrict(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Namba ya NIDA</label>
                  <input
                    type="text"
                    value={impIdNumber}
                    onChange={(e) => setImpIdNumber(e.target.value)}
                    className="w-full px-3 py-2 font-mono-num border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Shughuli / Biashara</label>
                  <input
                    type="text"
                    value={impOccupation}
                    onChange={(e) => setImpOccupation(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Jina la Mdhamini *</label>
                  <input
                    type="text"
                    required
                    value={impWitnessName}
                    onChange={(e) => setImpWitnessName(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Simu ya Mdhamini *</label>
                  <input
                    type="tel"
                    required
                    value={impWitnessPhone}
                    onChange={(e) => setImpWitnessPhone(e.target.value)}
                    className="w-full px-3 py-2 font-mono-num border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">Dhamana (Hiari)</label>
                  <input
                    type="text"
                    value={impCollateral}
                    onChange={(e) => setImpCollateral(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setImportTarget(null)}
                  disabled={savingImport}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  Ghairi
                </button>
                <button
                  type="submit"
                  disabled={savingImport}
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
                >
                  {savingImport ? 'Inasajili...' : 'Sajili Mteja'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Sync Unsynced Customers -> Google Contacts */}
      {showSyncPicker && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4 shadow-xl max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <Building2 className="w-4 h-4 text-emerald-700" />
                  <span>Hifadhi Wateja Kwenda Google Contacts</span>
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Chagua wateja ambao hawapo kwenye Google Contacts ili namba zao zihifadhiwe kiotomatiki
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSyncPicker(false)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {unsyncedCustomers.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500">
                Wateja wote wa {company.companyName} tayari wapo kwenye Google Contacts yako!
              </div>
            ) : (
              <div className="overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-lg max-h-72">
                {unsyncedCustomers.map((c) => {
                  const checked = selectedSyncCustomerIds.includes(c.id);
                  return (
                    <label
                      key={c.id}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs hover:bg-slate-50 cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedSyncCustomerIds((prev) => [...prev, c.id]);
                            } else {
                              setSelectedSyncCustomerIds((prev) =>
                                prev.filter((id) => id !== c.id),
                              );
                            }
                          }}
                          className="rounded border-slate-300"
                        />
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 truncate">{c.fullName}</div>
                          <div className="text-[11px] text-slate-500 font-mono-num truncate">
                            {c.phone} {c.email ? `· ${c.email}` : ''}
                          </div>
                        </div>
                      </div>
                      <span className="text-[11px] text-slate-400 shrink-0">{c.district}</span>
                    </label>
                  );
                })}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowSyncPicker(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Funga
              </button>
              {unsyncedCustomers.length > 0 && (
                <button
                  type="button"
                  disabled={selectedSyncCustomerIds.length === 0}
                  onClick={() => {
                    const list = unsyncedCustomers.filter((c) =>
                      selectedSyncCustomerIds.includes(c.id),
                    );
                    setShowSyncPicker(false);
                    setPendingMutation({ kind: 'sync_customers', customersToSync: list });
                  }}
                  className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50"
                >
                  Hifadhi ({selectedSyncCustomerIds.length}) Kwenda Google
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Mandatory User Confirmation Dialog for ALL Google Contacts Mutations */}
      {pendingMutation && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div
                  className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                    pendingMutation.kind === 'delete'
                      ? 'bg-red-50 text-red-700'
                      : 'bg-amber-50 text-amber-700'
                  }`}
                >
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900">
                    {pendingMutation.kind === 'create'
                      ? 'Thibitisha Kuongeza Anwani'
                      : pendingMutation.kind === 'update'
                        ? 'Thibitisha Kubadilisha Anwani'
                        : pendingMutation.kind === 'delete'
                          ? 'Thibitisha Kufuta Anwani Kabisa'
                          : 'Thibitisha Kuhifadhi Wateja Kwenda Google'}
                  </h4>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Hatua hii itabadilisha taarifa kwenye akaunti yako ya Google Contacts.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPendingMutation(null)}
                disabled={executingMutation}
                className="p-1 text-slate-400 hover:text-slate-700 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700 space-y-1">
              {pendingMutation.kind === 'create' && (
                <>
                  <div>
                    <strong>Jina:</strong> {pendingMutation.payload.givenName}{' '}
                    {pendingMutation.payload.familyName}
                  </div>
                  {pendingMutation.payload.phone && (
                    <div>
                      <strong>Simu:</strong> {pendingMutation.payload.phone}
                    </div>
                  )}
                  {pendingMutation.payload.email && (
                    <div>
                      <strong>Email:</strong> {pendingMutation.payload.email}
                    </div>
                  )}
                </>
              )}
              {pendingMutation.kind === 'update' && (
                <>
                  <div>
                    Sasisha taarifa za <strong>{pendingMutation.displayName}</strong> katika Google
                    Contacts?
                  </div>
                  <div>
                    <strong>Simu Mpya:</strong> {pendingMutation.payload.phone || '-'}
                  </div>
                </>
              )}
              {pendingMutation.kind === 'delete' && (
                <div>
                  Je, una uhakika unataka kufuta anwani{' '}
                  <strong>{pendingMutation.contact.displayName}</strong> kabisa kutoka Google
                  Contacts? Hatua hii haiwezi kurejeshwa.
                </div>
              )}
              {pendingMutation.kind === 'sync_customers' && (
                <>
                  <div>
                    Wateja <strong>{pendingMutation.customersToSync.length}</strong> wataongezwa
                    kwenye Google Contacts yako:
                  </div>
                  <div className="text-[11px] text-slate-600 pt-1">
                    {pendingMutation.customersToSync
                      .slice(0, 5)
                      .map((c) => `${c.fullName} (${c.phone})`)
                      .join(', ')}
                    {pendingMutation.customersToSync.length > 5
                      ? ` na wengine ${pendingMutation.customersToSync.length - 5}`
                      : ''}
                  </div>
                </>
              )}
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingMutation(null)}
                disabled={executingMutation}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Ghairi
              </button>
              <button
                type="button"
                onClick={() => void handleExecutePendingMutation()}
                disabled={executingMutation}
                className={`px-4 py-2 text-xs font-semibold text-white rounded-lg disabled:opacity-60 ${
                  pendingMutation.kind === 'delete'
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-emerald-700 hover:bg-emerald-800'
                }`}
              >
                {executingMutation ? 'Inatekeleza...' : 'Thibitisha'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
