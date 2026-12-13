import { WorkspaceAuthExpiredError } from './googleSlidesApi';

const PEOPLE_API_BASE = 'https://people.googleapis.com/v1';

export interface PeoplePersonRaw {
  resourceName: string;
  etag?: string;
  metadata?: {
    sources?: { type?: string; id?: string; updateTime?: string }[];
  };
  names?: { displayName?: string; givenName?: string; familyName?: string }[];
  emailAddresses?: { value?: string; type?: string; formattedType?: string }[];
  phoneNumbers?: { value?: string; canonicalForm?: string; type?: string; formattedType?: string }[];
  addresses?: {
    formattedValue?: string;
    streetAddress?: string;
    city?: string;
    region?: string;
    country?: string;
    type?: string;
  }[];
  organizations?: { name?: string; title?: string; department?: string }[];
  biographies?: { value?: string }[];
  birthdays?: { date?: { year?: number; month?: number; day?: number }; text?: string }[];
  genders?: { formattedValue?: string; value?: string }[];
  photos?: { url?: string; default?: boolean }[];
}

export interface GoogleContactItem {
  resourceName: string;
  etag: string;
  displayName: string;
  givenName: string;
  familyName: string;
  primaryPhone: string;
  phones: string[];
  primaryEmail: string;
  emails: string[];
  street: string;
  city: string;
  formattedAddress: string;
  organization: string;
  jobTitle: string;
  notes: string;
  photoUrl: string;
  sourceKind: 'contacts' | 'other' | 'directory';
}

export interface MyPeopleProfile {
  resourceName: string;
  displayName: string;
  emails: string[];
  phones: string[];
  addresses: string[];
  organization: string;
  jobTitle: string;
  birthday: string;
  gender: string;
  photoUrl: string;
}

export interface ContactInputPayload {
  givenName: string;
  familyName?: string;
  phone: string;
  email?: string;
  street?: string;
  city?: string;
  organization?: string;
  jobTitle?: string;
  notes?: string;
}

async function peopleRequest<T>(
  path: string,
  token: string,
  init: RequestInit = {},
): Promise<T> {
  const res = await fetch(`${PEOPLE_API_BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });

  if (res.status === 401) {
    throw new WorkspaceAuthExpiredError(
      'Muda wa ruhusa ya Google Contacts umeisha. Tafadhali ingia tena na Google.',
    );
  }

  if (!res.ok) {
    let message = `People API Error (${res.status})`;
    try {
      const data = (await res.json()) as { error?: { message?: string } };
      if (data?.error?.message) {
        message = data.error.message;
      }
    } catch {
      // ignore non-json body
    }
    throw new Error(message);
  }

  if (res.status === 204) {
    return {} as T;
  }

  const text = await res.text();
  if (!text) return {} as T;
  return JSON.parse(text) as T;
}

function mapRawPersonToContact(
  person: PeoplePersonRaw,
  sourceKind: GoogleContactItem['sourceKind'],
): GoogleContactItem {
  const primaryName = person.names?.[0];
  const phones = (person.phoneNumbers || [])
    .map((p) => (p.value || p.canonicalForm || '').trim())
    .filter(Boolean);
  const emails = (person.emailAddresses || [])
    .map((e) => (e.value || '').trim())
    .filter(Boolean);
  const primaryAddr = person.addresses?.[0];
  const primaryOrg = person.organizations?.[0];
  const nonDefaultPhoto = person.photos?.find((p) => !p.default)?.url || person.photos?.[0]?.url || '';

  const fallbackName = emails[0] || phones[0] || 'Bila Jina';
  const displayName =
    (primaryName?.displayName || '').trim() ||
    [primaryName?.givenName, primaryName?.familyName].filter(Boolean).join(' ').trim() ||
    fallbackName;

  return {
    resourceName: person.resourceName,
    etag: person.etag || '',
    displayName,
    givenName: (primaryName?.givenName || displayName).trim(),
    familyName: (primaryName?.familyName || '').trim(),
    primaryPhone: phones[0] || '',
    phones,
    primaryEmail: emails[0] || '',
    emails,
    street: (primaryAddr?.streetAddress || '').trim(),
    city: (primaryAddr?.city || primaryAddr?.region || '').trim(),
    formattedAddress:
      (primaryAddr?.formattedValue || '').trim() ||
      [primaryAddr?.streetAddress, primaryAddr?.city, primaryAddr?.region, primaryAddr?.country]
        .filter(Boolean)
        .join(', '),
    organization: (primaryOrg?.name || '').trim(),
    jobTitle: (primaryOrg?.title || '').trim(),
    notes: (person.biographies?.[0]?.value || '').trim(),
    photoUrl: nonDefaultPhoto,
    sourceKind,
  };
}

export async function getMyPeopleProfile(token: string): Promise<MyPeopleProfile> {
  const fields =
    'names,emailAddresses,phoneNumbers,addresses,organizations,birthdays,genders,photos';
  const raw = await peopleRequest<PeoplePersonRaw>(
    `/people/me?personFields=${encodeURIComponent(fields)}`,
    token,
  );

  const bday = raw.birthdays?.[0];
  const birthdayStr = bday?.date
    ? [
        bday.date.day ? String(bday.date.day).padStart(2, '0') : '',
        bday.date.month ? String(bday.date.month).padStart(2, '0') : '',
        bday.date.year ? String(bday.date.year) : '',
      ]
        .filter(Boolean)
        .join('/')
    : bday?.text || '';

  return {
    resourceName: raw.resourceName,
    displayName: raw.names?.[0]?.displayName || 'Mtumiaji wa Google',
    emails: (raw.emailAddresses || []).map((e) => e.value || '').filter(Boolean),
    phones: (raw.phoneNumbers || []).map((p) => p.value || p.canonicalForm || '').filter(Boolean),
    addresses: (raw.addresses || [])
      .map(
        (a) =>
          a.formattedValue ||
          [a.streetAddress, a.city, a.region, a.country].filter(Boolean).join(', '),
      )
      .filter(Boolean),
    organization: raw.organizations?.[0]?.name || '',
    jobTitle: raw.organizations?.[0]?.title || '',
    birthday: birthdayStr,
    gender: raw.genders?.[0]?.formattedValue || raw.genders?.[0]?.value || '',
    photoUrl: raw.photos?.find((p) => !p.default)?.url || raw.photos?.[0]?.url || '',
  };
}

export async function listGoogleContacts(
  token: string,
  pageSize = 100,
): Promise<GoogleContactItem[]> {
  const fields = 'names,emailAddresses,phoneNumbers,addresses,organizations,biographies,photos,metadata';
  const data = await peopleRequest<{ connections?: PeoplePersonRaw[] }>(
    `/people/me/connections?personFields=${encodeURIComponent(fields)}&sortOrder=LAST_MODIFIED_DESCENDING&pageSize=${pageSize}`,
    token,
  );
  return (data.connections || []).map((p) => mapRawPersonToContact(p, 'contacts'));
}

export async function searchGoogleContacts(
  token: string,
  query: string,
): Promise<GoogleContactItem[]> {
  const q = query.trim();
  if (!q) return listGoogleContacts(token);
  const readMask = 'names,emailAddresses,phoneNumbers,addresses,organizations,biographies,photos,metadata';
  const data = await peopleRequest<{ results?: { person?: PeoplePersonRaw }[] }>(
    `/people:searchContacts?query=${encodeURIComponent(q)}&readMask=${encodeURIComponent(readMask)}&pageSize=30`,
    token,
  );
  return (data.results || [])
    .map((r) => r.person)
    .filter((p): p is PeoplePersonRaw => Boolean(p))
    .map((p) => mapRawPersonToContact(p, 'contacts'));
}

export async function listOtherContacts(
  token: string,
  pageSize = 100,
): Promise<GoogleContactItem[]> {
  const readMask = 'names,emailAddresses,phoneNumbers,photos,metadata';
  const data = await peopleRequest<{ otherContacts?: PeoplePersonRaw[] }>(
    `/otherContacts?readMask=${encodeURIComponent(readMask)}&pageSize=${pageSize}`,
    token,
  );
  return (data.otherContacts || []).map((p) => mapRawPersonToContact(p, 'other'));
}

export async function listDirectoryPeople(
  token: string,
  query?: string,
): Promise<{ items: GoogleContactItem[]; notice?: string }> {
  const readMask = 'names,emailAddresses,phoneNumbers,addresses,organizations,photos';
  const q = (query || '').trim();
  const url = q
    ? `/people:searchDirectoryPeople?query=${encodeURIComponent(q)}&readMask=${encodeURIComponent(readMask)}&sources=DIRECTORY_SOURCE_TYPE_DOMAIN_PROFILE&pageSize=50`
    : `/people:listDirectoryPeople?readMask=${encodeURIComponent(readMask)}&sources=DIRECTORY_SOURCE_TYPE_DOMAIN_PROFILE&pageSize=50`;
  try {
    const data = await peopleRequest<{ people?: PeoplePersonRaw[] }>(url, token);
    return {
      items: (data.people || []).map((p) => mapRawPersonToContact(p, 'directory')),
    };
  } catch (err) {
    if (err instanceof WorkspaceAuthExpiredError) throw err;
    return {
      items: [],
      notice:
        'Orodha ya Taasisi (Workspace Directory) inapatikana kwa akaunti za shirika za Google Workspace pekee.',
    };
  }
}

function buildPersonPayload(input: ContactInputPayload) {
  const payload: Record<string, unknown> = {
    names: [
      {
        givenName: input.givenName.trim(),
        ...(input.familyName?.trim() ? { familyName: input.familyName.trim() } : {}),
      },
    ],
    phoneNumbers: input.phone.trim()
      ? [{ value: input.phone.trim(), type: 'mobile' }]
      : [],
    emailAddresses: input.email?.trim()
      ? [{ value: input.email.trim(), type: 'work' }]
      : [],
    addresses:
      input.street?.trim() || input.city?.trim()
        ? [
            {
              streetAddress: input.street?.trim() || '',
              city: input.city?.trim() || '',
              country: 'Tanzania',
              type: 'home',
            },
          ]
        : [],
    organizations:
      input.organization?.trim() || input.jobTitle?.trim()
        ? [
            {
              name: input.organization?.trim() || '',
              title: input.jobTitle?.trim() || '',
            },
          ]
        : [],
    biographies: input.notes?.trim()
      ? [{ value: input.notes.trim(), contentType: 'TEXT_PLAIN' }]
      : [],
  };
  return payload;
}

export async function createGoogleContact(
  token: string,
  input: ContactInputPayload,
): Promise<GoogleContactItem> {
  const raw = await peopleRequest<PeoplePersonRaw>('/people:createContact', token, {
    method: 'POST',
    body: JSON.stringify(buildPersonPayload(input)),
  });
  return mapRawPersonToContact(raw, 'contacts');
}

export async function updateGoogleContact(
  token: string,
  resourceName: string,
  etag: string,
  input: ContactInputPayload,
): Promise<GoogleContactItem> {
  const updateFields = [
    'names',
    'phoneNumbers',
    'emailAddresses',
    'addresses',
    'organizations',
    'biographies',
  ].join(',');
  const raw = await peopleRequest<PeoplePersonRaw>(
    `/${resourceName}:updateContact?updatePersonFields=${encodeURIComponent(updateFields)}`,
    token,
    {
      method: 'PATCH',
      body: JSON.stringify({
        etag,
        ...buildPersonPayload(input),
      }),
    },
  );
  return mapRawPersonToContact(raw, 'contacts');
}

export async function deleteGoogleContact(
  token: string,
  resourceName: string,
): Promise<void> {
  await peopleRequest<Record<string, never>>(`/${resourceName}:deleteContact`, token, {
    method: 'DELETE',
  });
}
