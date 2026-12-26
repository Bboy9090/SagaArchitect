'use client';

import { useState } from 'react';
import type { CanonStatus, Location } from '@/lib/types';
import { Button } from '@/components/ui/Button';

interface LocationFormProps {
  universeId: string;
  onSave: (location: Omit<Location, 'id'>) => void;
  onCancel: () => void;
  /** Existing location to edit (fields prefilled). */
  initial?: Partial<Location>;
}

export function LocationForm({ universeId, onSave, onCancel, initial }: LocationFormProps) {
  const [form, setForm] = useState({
    name: initial?.name ?? '',
    type: initial?.type ?? '',
    region: initial?.region ?? '',
    description: initial?.description ?? '',
    strategic_value: initial?.strategic_value ?? '',
    mythic_importance: initial?.mythic_importance ?? '',
    canon_status: (initial?.canon_status ?? 'draft') as CanonStatus,
  });

  const inputClass = 'w-full bg-[#0a0a0f] border border-[#c9a84c]/30 text-white rounded px-3 py-2 text-sm focus:outline-none focus:border-[#c9a84c] placeholder-gray-600';
  const labelClass = 'block text-xs font-medium text-gray-400 mb-1';

  const handleSave = () => {
    if (!form.name.trim()) return;
    onSave({ universe_id: universeId, ...form, name: form.name.trim() });
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={labelClass}>Name *</label>
          <input className={inputClass} value={form.name} onChange={e => setForm(p => ({ ...p, name: e.target.value }))} placeholder="Location name" />
        </div>
        <div>
          <label className={labelClass}>Type</label>
          <input className={inputClass} value={form.type} onChange={e => setForm(p => ({ ...p, type: e.target.value }))} placeholder="e.g., City, Ruin, Fortress" />
        </div>
      </div>
      <div>
        <label className={labelClass}>Region</label>
        <input className={inputClass} value={form.region} onChange={e => setForm(p => ({ ...p, region: e.target.value }))} placeholder="Region or territory" />
      </div>
      <div>
        <label className={labelClass}>Description</label>
        <textarea className={inputClass} rows={3} value={form.description} onChange={e => setForm(p => ({ ...p, description: e.target.value }))} placeholder="What is this place like?" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={labelClass}>Strategic value</label>
          <textarea className={inputClass} rows={2} value={form.strategic_value} onChange={e => setForm(p => ({ ...p, strategic_value: e.target.value }))} placeholder="Why does it matter in conflicts?" />
        </div>
        <div>
          <label className={labelClass}>Mythic importance</label>
          <textarea className={inputClass} rows={2} value={form.mythic_importance} onChange={e => setForm(p => ({ ...p, mythic_importance: e.target.value }))} placeholder="Legends tied to this place" />
        </div>
      </div>
      <div>
        <label className={labelClass}>Canon status</label>
        <select className={inputClass} value={form.canon_status} onChange={e => setForm(p => ({ ...p, canon_status: e.target.value as CanonStatus }))}>
          {(['canon', 'draft', 'alternate', 'deprecated', 'mystery'] as CanonStatus[]).map(s => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
      </div>
      <div className="flex gap-2 pt-2">
        <Button variant="gold" onClick={handleSave} disabled={!form.name.trim()}>Save Location</Button>
        <Button variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}
