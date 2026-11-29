import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useConfig, useMe } from '../hooks/data';
import { useAction } from '../hooks/useAction';
import { useSeo } from '../hooks/useSeo';
import { api, toForm } from '../services/api';
import { titleCase, truncate } from '../utils/format';

type Result = { cropType: string; symptoms: string; diagnosis: string; treatment: string; confidence: number; source: 'image' | 'symptoms' };
type Scan = { id: string; cropType: string; symptoms: string; diagnosis: string; confidence: number };

export default function DiseaseDetection() {
  const { company, visionEnabled } = useConfig();
  const { user } = useMe();
  useSeo('AI Crop Disease Detection', {
    description: `Describe your crop's symptoms or upload a photo for a likely diagnosis and suggested treatment, free from ${company.name}.`,
  });
  const [cropType, setCropType] = useState('dragon_fruit');
  const [symptoms, setSymptoms] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const recent = useQuery({
    queryKey: ['scans', user?.id],
    queryFn: () => api<{ scans: Scan[] }>('/api/disease-detection/recent'),
    enabled: Boolean(user),
  });
  const diagnose = useAction(
    () => api<Result & { message?: string }>('/api/disease-detection', { form: toForm({ cropType, symptoms, image: file }) }),
    { silent: true, invalidate: [['scans']], onSuccess: (r) => { setResult(r); window.scrollTo({ top: 0, behavior: 'smooth' }); } },
  );
  const submit = (e: FormEvent) => {
    e.preventDefault();
    diagnose.run();
  };

  if (result) {
    const pct = Math.round((result.confidence || 0) * 100);
    const tone = result.confidence > 0.8 ? 'bg-green-100 text-green-800' : result.confidence > 0.6 ? 'bg-yellow-100 text-yellow-800' : 'bg-red-100 text-red-800';
    return (
      <section className="mx-auto max-w-3xl">
        <h1 className="mb-6 text-3xl font-bold">Diagnosis Results</h1>
        <div className="card space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xl font-bold">Crop: {titleCase(result.cropType)}</h2>
            <span className={`rounded-full px-3 py-1 text-sm font-bold ${tone}`}>Confidence: {pct}%</span>
          </div>
          <div>
            <p className="font-semibold text-slate-700">Symptoms Described:</p>
            <p className="text-slate-600">{result.symptoms}</p>
          </div>
          <div className="rounded border-l-4 border-amber-500 bg-amber-50 p-4">
            <p className="font-semibold text-slate-700">Diagnosis:</p>
            <p className="text-lg font-bold text-slate-900">{result.diagnosis}</p>
          </div>
          <div className="rounded border-l-4 border-green-500 bg-green-50 p-4">
            <p className="font-semibold text-slate-700">Recommended Treatment:</p>
            <p className="text-slate-800">{result.treatment}</p>
          </div>
          {result.confidence <= 0.6 && (
            <p className="text-sm text-slate-600">Confidence is low. Add more detail about the symptoms, or talk to our team for an expert opinion.</p>
          )}
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={() => { setResult(null); setSymptoms(''); setFile(null); }} className="btn-primary">Diagnose Another</button>
            <Link to="/contact" className="btn-outline">Need Expert Help?</Link>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-3xl">
      <h1 className="mb-2 text-3xl font-bold">AI Crop Disease Detection</h1>
      <p className="mb-6 text-slate-600">Describe the symptoms or upload an image to get AI-powered diagnosis for your crops.</p>
      <div className="card">
        <form onSubmit={submit} className="space-y-4">
          <div>
            <label htmlFor="crop" className="label">Crop Type</label>
            <select id="crop" value={cropType} onChange={(e) => setCropType(e.target.value)} className="input">
              <option value="dragon_fruit">Dragon Fruit</option>
              <option value="avocado">Avocado</option>
              <option value="tomato">Tomato</option>
              <option value="maize">Maize</option>
              <option value="general">General Crop</option>
            </select>
          </div>
          <div>
            <label htmlFor="sym" className="label">Describe Symptoms *</label>
            <textarea id="sym" rows={4} required value={symptoms} onChange={(e) => setSymptoms(e.target.value)} className="input" placeholder="e.g., Yellow spots on leaves, wilting stems, fruit rot..." />
          </div>
          <div>
            <label htmlFor="img" className="label">Upload Image (Optional)</label>
            <input id="img" type="file" accept="image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="mt-1 block w-full text-sm text-slate-600 file:mr-3 file:rounded file:border-0 file:bg-amber-50 file:px-3 file:py-2 file:font-semibold file:text-amber-800" />
            {!visionEnabled && <p className="mt-1 text-xs text-slate-500">The photo is saved with your scan; the diagnosis is based on the symptoms you describe.</p>}
          </div>
          <button type="submit" disabled={diagnose.isPending || !symptoms.trim()} className="btn-primary w-full py-3 text-base">
            {diagnose.isPending ? 'Analysing…' : 'Diagnose Disease'}
          </button>
        </form>
        <div className="mt-6 rounded bg-slate-50 p-4 text-sm text-slate-700">
          <p className="font-semibold">How it works:</p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>AI analyzes symptoms using our disease database</li>
            <li>Provides diagnosis, treatment, and confidence score</li>
            <li>For accurate results, describe symptoms in detail</li>
          </ul>
        </div>
      </div>
      {(recent.data?.scans.length ?? 0) > 0 && (
        <div className="card mt-6">
          <h2 className="mb-3 text-xl font-bold">Your Recent Scans</h2>
          <div className="divide-y">
            {recent.data!.scans.map((s) => (
              <div key={s.id} className="flex items-center justify-between gap-3 py-3">
                <div>
                  <p className="font-semibold">{s.diagnosis} <span className="font-normal text-slate-500">- {titleCase(s.cropType)}</span></p>
                  <p className="text-sm text-slate-600">{truncate(s.symptoms, 70)}</p>
                </div>
                <span className="rounded bg-slate-100 px-2 py-1 text-sm font-bold">{Math.round((s.confidence || 0) * 100)}%</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
