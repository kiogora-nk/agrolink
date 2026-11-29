import { useConfig } from '../hooks/data';
import { IconFacebook, IconInstagram, IconLinkedin, IconTiktok, IconWhatsapp, IconX, IconYoutube } from './Icons';

/** Icon-only social links; only networks with a real URL render (no dead '#' links). */
export function SocialRow({ className = 'gap-3' }: { className?: string }) {
  const { social } = useConfig();
  const items = [
    { href: social.whatsapp, label: 'WhatsApp', cls: 'bg-green-500 hover:bg-green-600', Icon: IconWhatsapp },
    { href: social.youtube, label: 'YouTube', cls: 'bg-red-600 hover:bg-red-700', Icon: IconYoutube },
    { href: social.instagram, label: 'Instagram', cls: 'bg-pink-600 hover:bg-pink-700', Icon: IconInstagram },
    { href: social.facebook, label: 'Facebook', cls: 'bg-blue-600 hover:bg-blue-700', Icon: IconFacebook },
    { href: social.tiktok, label: 'TikTok', cls: 'bg-black hover:bg-gray-800', Icon: IconTiktok },
    { href: social.x, label: 'X (Twitter)', cls: 'bg-black hover:bg-gray-800', Icon: IconX },
    { href: social.linkedin, label: 'LinkedIn', cls: 'bg-blue-700 hover:bg-blue-800', Icon: IconLinkedin },
  ].filter((i) => i.href);
  return (
    <div className={`flex flex-wrap ${className}`}>
      {items.map(({ href, label, cls, Icon }) => (
        <a key={label} href={href} target="_blank" rel="noopener" aria-label={label} title={label}
          className={`inline-flex h-10 w-10 items-center justify-center rounded-full text-white transition ${cls}`}>
          <Icon />
        </a>
      ))}
    </div>
  );
}
