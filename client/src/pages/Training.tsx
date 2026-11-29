import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { IconMail, IconPhone, IconWhatsapp } from '../components/Icons';
import { FieldError } from '../components/ui';
import { useConfig, useMe } from '../hooks/data';
import { useAction } from '../hooks/useAction';
import { useSeo } from '../hooks/useSeo';
import { api } from '../services/api';
import { telLink, waLink } from '../utils/format';

const schema = z.object({
  name: z.string().trim().min(1, 'Please enter your name.').max(120),
  email: z.string().trim().email('Please enter a valid email address.'),
  phone: z.string().trim().min(9, 'Please enter a valid phone number.').max(20),
  sessionType: z.enum(['seedling', 'farming', 'marketing', 'dragon_fruit', 'avocado', 'other']),
  preferredDate: z.string().optional(),
  message: z.string().max(5000).optional(),
});
type Values = z.infer<typeof schema>;

export default function Training() {
  const { company } = useConfig();
  const { user } = useMe();
  useSeo('Book Farming Training', {
    description: `Book a hands-on training session with ${company.name} on growing dragon fruits and avocados in Kenya: planting, care and best practices.`,
  });
  const { register, handleSubmit, reset, formState: { errors } } = useForm<Values>({
    resolver: zodResolver(schema),
    values: { name: user?.username ?? '', email: user?.email ?? '', phone: user?.phone ?? '', sessionType: 'dragon_fruit', preferredDate: '', message: '' },
    resetOptions: { keepDirtyValues: true },
  });
  const book = useAction((v: Values) => api<{ message: string }>('/api/training', { body: v }), { onSuccess: () => reset() });
  const today = new Date().toISOString().slice(0, 10);

  return (
    <section className="mx-auto max-w-3xl">
      <h1 className="mb-4 text-3xl font-bold">Book a Training Session</h1>
      <div className="card">
        <p className="mb-6 text-slate-600">Learn modern farming techniques for dragon fruits, avocados, and more. Our experts will guide you through best practices.</p>
        <form onSubmit={handleSubmit((v) => book.run(v))} className="grid gap-4 md:grid-cols-2" noValidate>
          <div>
            <label htmlFor="t-name" className="label">Full Name *</label>
            <input id="t-name" className="input" autoComplete="name" {...register('name')} />
            <FieldError message={errors.name?.message} />
          </div>
          <div>
            <label htmlFor="t-email" className="label">Email *</label>
            <input id="t-email" type="email" className="input" autoComplete="email" {...register('email')} />
            <FieldError message={errors.email?.message} />
          </div>
          <div>
            <label htmlFor="t-phone" className="label">Phone Number *</label>
            <input id="t-phone" type="tel" className="input" autoComplete="tel" {...register('phone')} />
            <FieldError message={errors.phone?.message} />
          </div>
          <div>
            <label htmlFor="t-type" className="label">Training Type</label>
            <select id="t-type" className="input" {...register('sessionType')}>
              <option value="seedling">Seedling Propagation</option>
              <option value="farming">General Farming Techniques</option>
              <option value="marketing">Marketing &amp; Sales</option>
              <option value="dragon_fruit">Dragon Fruit Farming</option>
              <option value="avocado">Avocado Farming</option>
              <option value="other">Other</option>
            </select>
          </div>
          <div>
            <label htmlFor="t-date" className="label">Preferred Date</label>
            <input id="t-date" type="date" min={today} className="input" {...register('preferredDate')} />
          </div>
          <div className="md:col-span-2">
            <label htmlFor="t-msg" className="label">Message / Specific Needs</label>
            <textarea id="t-msg" rows={4} className="input" placeholder="Tell us what you'd like to learn..." {...register('message')} />
          </div>
          <div className="md:col-span-2">
            <button type="submit" disabled={book.isPending} className="btn-primary w-full py-3 text-base">
              {book.isPending ? 'Booking…' : 'Book Training Session'}
            </button>
          </div>
        </form>
      </div>
      <div className="card mt-6">
        <h2 className="mb-4 text-xl font-bold">Or Contact Us Directly</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <a href={telLink(company.phone)} className="btn-dark py-3"><IconPhone /> Call Now</a>
          <a href={waLink(company.whatsapp)} target="_blank" rel="noopener" className="btn bg-green-600 py-3 text-white hover:bg-green-700"><IconWhatsapp /> WhatsApp</a>
          <a href={`mailto:${company.email}`} className="btn-outline py-3"><IconMail /> Email</a>
        </div>
      </div>
    </section>
  );
}
