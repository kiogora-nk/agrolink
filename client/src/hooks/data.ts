import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../services/api';
import type { SessionUser, SiteConfig } from '../types';

const FALLBACK_CONFIG: SiteConfig = {
  company: {
    name: 'BioFarm Fruits',
    phone: '0745395981',
    phoneAlt: '0746767123',
    whatsapp: '0745395981',
    whatsappAlt: '0746767123',
    email: 'biofreshf@gmail.com',
    address: 'Nairobi, Kenya',
  },
  social: {
    whatsapp: 'https://wa.me/254745395981',
    whatsappAlt: 'https://wa.me/254746767123',
    youtube: 'https://www.youtube.com/@bio_fresh_orchard',
    tiktok: 'https://www.tiktok.com/@dragon_fruit_012',
    instagram: '',
    facebook: '',
    x: '',
    linkedin: '',
  },
  content: {
    hero_tagline: 'Welcome to BioFarm Fruits',
    hero_title: 'Quality Dragon Fruits & Seedlings',
    hero_subtitle: 'We offer premium dragon fruits, avocado seedlings, and expert farming training.',
    contact_note: 'Reach out to us directly through phone, WhatsApp, or social media.',
  },
  cloudinaryCloud: '',
  cfBeaconToken: '',
  visionEnabled: false,
};

/**
 * Company details and editable copy. Falls back to built-in defaults so the
 * header, footer and contact links render instantly - and keep working even
 * while the API is asleep or down.
 */
export function useConfig(): SiteConfig {
  const { data } = useQuery({
    queryKey: ['config'],
    queryFn: () => api<SiteConfig>('/api/config'),
    staleTime: 5 * 60_000,
    gcTime: 60 * 60_000,
  });
  return data ?? FALLBACK_CONFIG;
}

export function useMe() {
  const q = useQuery({
    queryKey: ['me'],
    queryFn: () => api<{ user: SessionUser | null }>('/api/auth/me'),
    staleTime: 60_000,
    retry: 1,
  });
  return { user: q.data?.user ?? null, loading: q.isPending, error: q.error };
}

/** Does the signed-in user hold ANY of these permissions? (Interface only: the API decides.) */
export function useCan() {
  const { user } = useMe();
  return (...perms: string[]) => Boolean(user && perms.some((p) => user.permissions?.includes(p)));
}

export function useSetMe() {
  const qc = useQueryClient();
  return (user: SessionUser | null) => {
    qc.setQueryData(['me'], { user });
    // Anything cached for the previous user must not leak to the next.
    qc.removeQueries({ predicate: (q) => !['me', 'config'].includes(String(q.queryKey[0])) });
  };
}
