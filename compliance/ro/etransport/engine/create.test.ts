// `create` opens a draft with its goods and their summed weight; the input's
// other fields pass through as given.
import { describe, expect, it } from 'bun:test';
import { testHost } from '@zveltio/sdk/testing';
import { seed } from '../../../../testing/seed';
import { etransportActions } from './actions.js';

const trip = {
  transport_date: '2026-11-02',
  vehicle_plate: 'B-01-ABC',
  driver_name: 'Ion Pop',
  departure_address: 'Str. Mare 1',
  departure_county: 'CJ',
  destination_address: 'Str. Mică 2',
  destination_county: 'B',
};
const at = (path: string) => new URL(path, import.meta.url);
const setup = () => testHost({ dir: at('..'), actions: etransportActions, with: [{ dir: at('../../../../masterdata/') }] });

describe('create', () => {
  it('inserts a draft whose total weight is the sum of its goods', async () => {
    const host = setup();
    const goods = [
      { description: 'Steel', weight_kg: 1200.5 },
      { description: 'Bolts', weight_kg: 0.25 },
      { description: 'Labels' },
    ];
    await host.action('create', { ...trip, goods });
    expect(host.rows('etransport_declarations')).toMatchObject([{ vehicle_plate: 'B-01-ABC', goods, total_weight_kg: 1200.75, status: 'draft' }]);
  });

  it('takes the description and unit from a product named by its SKU', async () => {
    const host = setup();
    const p = seed(host, 'products', { sku: 'OT', name: 'Steel', unit: 'kg', nc_code: '72142000' }).id;
    expect(await host.action('create', { ...trip, goods: [{ product: 'OT', quantity: 2 }] })).toMatchObject({
      goods: [{ product_id: p, description: 'Steel', unit: 'kg', quantity: 2, tariff_code: '72142000' }],
    });
    await expect(host.action('create', { ...trip, goods: [{ product: 'no' }] })).rejects.toMatchObject({ code: 'product_not_found' });
    await expect(host.action('create', { ...trip, goods: [{ quantity: 2 }] })).rejects.toMatchObject({ code: 'description_required' });
  });
});
