import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { IconMail, IconPhone, IconWhatsapp } from '../components/Icons';
import { SocialRow } from '../components/SocialRow';
import { FieldError } from '../components/ui';
import { useConfig, useMe } from '../hooks/data';
import { useAction } from '../hooks/useAction';
import { useSeo } from '../hooks/useSeo';
import { api } from '../services/api';
import { telLink, waLink } from '../utils/format';

const schema = z.object({
  name: z.string().trim().min(1, 'Please enter your name.').max(120),
  email: z.string().trim().email('Please enter a valid email address.'),
  phone: z.string().max(20).optional(),
  subject: z.string().max(200).optional(),
  message: z.string().trim().min(1, 'Please write your message.').max(5000),
});
type Values = z.infer<typeof schema>;

export default function Contact() {
  const { company } = useConfig();
  const { user } = useMe();
  useSeo('Contact Us', {
    description: `Contact ${company.name} in ${company.address}. Call ${company.phone}, WhatsApp ${company.whatsapp} or email ${company.email} to order or ask a question.`,
  });
  const { register, handleSubmit, reset, formState: { errors } } = useForm<Values>({
    resolver: zodResolver(schema),
    values: { name: user?.username ?? '', email: user?.email ?? '', phone: user?.phone ?? '', subject: '', message: '' },
    resetOptions: { keepDirtyValues: true },
  });
  // The form keeps what was typed if sending fails; it only clears on success.
  const send = useAction((v: Values) => api<{ message: string }>('/api/contact', { body: v }), { onSuccess: () => reset() });

  return (
    <section>
      <h1 className="mb-6 text-3xl font-bold">Contact Us</h1>
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="card">
          <h2 className="mb-4 text-xl font-bold">Send Us a Message</h2>
          <form onSubmit={handleSubmit((v) => send.run(v))} className="space-y-4" noValidate>
            <div>
              <label htmlFor="c-name" className="label">Full Name *</label>
              <input id="c-name" className="input" autoComplete="name" {...register('name')} />
              <FieldError message={errors.name?.message} />
            </div>
            <div>
              <label htmlFor="c-email" className="label">Email *</label>
              <input id="c-email" type="email" className="input" autoComplete="email" {...register('email')} />
              <FieldError message={errors.email?.message} />
            </div>
            <div>
              <label htmlFor="c-phone" className="label">Phone Number</label>
              <input id="c-phone" type="tel" className="input" autoComplete="tel" {...register('phone')} />
            </div>
            <div>
              <label htmlFor="c-subject" className="label">Subject</label>
              <input id="c-subject" className="input" {...register('subject')} />
            </div>
            <div>
              <label htmlFor="c-msg" className="label">Message *</label>
              <textarea id="c-msg" rows={4} className="input" placeholder="How can we help you?" {...register('message')} />
              <FieldError message={errors.message?.message} />
            </div>
            <button type="submit" disabled={send.isPending} className="btn-primary w-full py-3 text-base">
              {send.isPending ? 'Sending…' : 'Send Message'}
            </button>
          </form>
        </div>
        <div className="space-y-6">
          <div className="card">
            <h2 className="mb-4 text-xl font-bold">Contact Directly</h2>
            <div className="space-y-4">
              <div className="flex gap-3">
                <span className="text-amber-600"><IconPhone /></span>
                <div>
                  <p className="font-semibold">Call Us</p>
                  <a href={telLink(company.phone)} className="text-amber-700 hover:underline">{company.phone}</a>
                  <span className="mx-2 text-slate-300">|</span>
                  <a href={telLink(company.phoneAlt)} className="text-amber-700 hover:underline">{company.phoneAlt}</a>
                </div>
              </div>
              <div className="flex gap-3">
                <span className="text-green-600"><IconWhatsapp /></span>
                <div>
                  <p className="font-semibold">WhatsApp</p>
                  <a href={waLink(company.whatsapp)} target="_blank" rel="noopener" className="text-amber-700 hover:underline">{company.whatsapp}</a>
                  <span className="mx-2 text-slate-300">|</span>
                  <a href={waLink(company.whatsappAlt)} target="_blank" rel="noopener" className="text-amber-700 hover:underline">{company.whatsappAlt}</a>
                </div>
              </div>
              <div className="flex gap-3">
                <span className="text-amber-600"><IconMail /></span>
                <div>
                  <p className="font-semibold">Email</p>
                  <a href={`mailto:${company.email}`} className="break-all text-amber-700 hover:underline">{company.email}</a>
                </div>
              </div>
            </div>
          </div>
          <div className="card">
            <h2 className="mb-4 text-xl font-bold">Follow Us</h2>
            <SocialRow />
          </div>
          <div className="card">
            <h2 className="mb-4 text-xl font-bold">Working Hours</h2>
            <ul className="space-y-2 text-slate-700">
              <li><span className="font-semibold">Monday - Friday:</span> 8:00 AM - 6:00 PM</li>
              <li><span className="font-semibold">Saturday:</span> 9:00 AM - 4:00 PM</li>
              <li><span className="font-semibold">Sunday:</span> Closed</li>
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}
