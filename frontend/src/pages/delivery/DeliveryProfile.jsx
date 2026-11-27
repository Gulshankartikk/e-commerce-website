import { useEffect, useState } from 'react';
import { useDispatch } from 'react-redux';
import toast from 'react-hot-toast';
import api from '../../api/axios.js';
import { setUser } from '../../features/authSlice.js';
import { TableSkeleton } from '../../components/ui/Skeletons.jsx';

/** Delivery Agent profile & vehicle/zone settings. */
export default function DeliveryProfile() {
  const dispatch = useDispatch();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: '',
    email: '',
    phone: '',
    vehicleType: 'bike',
    vehicleNumber: '',
    hubCity: 'Mumbai',
    servicePincodes: '',
    isAvailable: true,
  });

  useEffect(() => {
    api
      .get('/delivery/profile')
      .then(({ data }) => {
        const p = data.profile;
        setForm({
          name: p.user?.name || '',
          email: p.user?.email || '',
          phone: p.phone || p.user?.phone || '',
          vehicleType: p.vehicleType || 'bike',
          vehicleNumber: p.vehicleNumber || '',
          hubCity: p.hubCity || 'Mumbai',
          servicePincodes: (p.servicePincodes || []).join(', '),
          isAvailable: p.isAvailable !== false,
        });
      })
      .catch((e) => toast.error(e.message))
      .finally(() => setLoading(false));
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { data } = await api.put('/delivery/profile', {
        name: form.name,
        phone: form.phone,
        vehicleType: form.vehicleType,
        vehicleNumber: form.vehicleNumber,
        hubCity: form.hubCity,
        servicePincodes: form.servicePincodes,
        isAvailable: form.isAvailable,
      });
      if (data.profile?.user) dispatch(setUser(data.profile.user));
      toast.success('Courier profile updated');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <TableSkeleton rows={4} />;

  return (
    <div className="card-surface max-w-2xl p-6">
      <h1 className="mb-1 text-xl font-bold text-[#202923]">Delivery Partner Profile</h1>
      <p className="mb-6 text-xs text-[#65716A]">Manage your vehicle details, assigned hub, and serviceable pincodes</p>

      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs font-bold uppercase text-[#202923]">Full Name</label>
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="input-field" />
        </div>
        <div>
          <label className="mb-1 block text-xs font-bold uppercase text-[#202923]">Email</label>
          <input value={form.email} disabled className="input-field opacity-60" />
        </div>
        <div>
          <label className="mb-1 block text-xs font-bold uppercase text-[#202923]">Mobile Phone</label>
          <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="input-field" />
        </div>
        <div>
          <label className="mb-1 block text-xs font-bold uppercase text-[#202923]">Hub City</label>
          <input value={form.hubCity} onChange={(e) => setForm({ ...form, hubCity: e.target.value })} className="input-field" />
        </div>
        <div>
          <label className="mb-1 block text-xs font-bold uppercase text-[#202923]">Vehicle Type</label>
          <select value={form.vehicleType} onChange={(e) => setForm({ ...form, vehicleType: e.target.value })} className="input-field">
            <option value="bike">Bike</option>
            <option value="scooter">Scooter</option>
            <option value="van">Delivery Van</option>
            <option value="car">Car</option>
            <option value="bicycle">E-Cycle</option>
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-bold uppercase text-[#202923]">Vehicle Number</label>
          <input
            value={form.vehicleNumber}
            onChange={(e) => setForm({ ...form, vehicleNumber: e.target.value.toUpperCase() })}
            placeholder="MH01FS2026"
            className="input-field uppercase"
          />
        </div>
        <div className="sm:col-span-2">
          <label className="mb-1 block text-xs font-bold uppercase text-[#202923]">Service Pincodes (comma separated)</label>
          <input
            value={form.servicePincodes}
            onChange={(e) => setForm({ ...form, servicePincodes: e.target.value })}
            placeholder="400001, 400002, 400050"
            className="input-field"
          />
        </div>
        <label className="flex items-center gap-2 text-sm text-[#202923] sm:col-span-2">
          <input
            type="checkbox"
            checked={form.isAvailable}
            onChange={(e) => setForm({ ...form, isAvailable: e.target.checked })}
            className="h-4 w-4 accent-[#087F65]"
          />
          Available for new delivery assignments
        </label>
        <button type="submit" disabled={saving} className="btn-primary sm:col-span-2">
          {saving ? 'Saving…' : 'Save Courier Profile'}
        </button>
      </form>
    </div>
  );
}
