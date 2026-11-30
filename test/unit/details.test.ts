// FR-B2 — inspector details.
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildDetails } from '../../src/core/diagrams/details';
import { englishLocalizer } from '../../src/core/l10n';
import { loadProject } from './helpers/python';

const SAMPLE = join(__dirname, '../fixtures/sample-project');

describe('buildDetails', () => {
  it('method: name, file · kind, signature, params', async () => {
    const { index } = await loadProject(SAMPLE);
    const d = buildDetails(index.ir, 'shop.services.OrderService.create', englishLocalizer);
    expect(d).toMatchObject({
      name: 'create', kindLabel: 'method', status: 'implemented', signature: 'create(product: Product) → Order',
      location: { file: 'src/shop/services.py', line: 11 }, returnType: 'Order', params: [{ name: 'product', type: 'Product', kind: 'positional' }],
    });
  });

  it('class: bases, subclasses, members; interface kind label', async () => {
    const { index } = await loadProject(SAMPLE);
    expect(buildDetails(index.ir, 'shop.models.Product', englishLocalizer)).toMatchObject({
      kindLabel: 'class', bases: [{ label: 'Priced', fqn: 'shop.models.Priced' }], description: 'A product in the catalog.', descriptionSource: 'comment',
      members: [
        { fqn: 'shop.models.Product.sku', label: 'sku: str', section: 'field' },
        { fqn: 'shop.models.Product.title', label: 'title: str', section: 'field' },
        { fqn: 'shop.models.Product.base_price', label: 'base_price: float', section: 'field' },
        { fqn: 'shop.models.Product.__init__', section: 'method' },
        { fqn: 'shop.models.Product.price', section: 'method' },
      ],
    });
    expect(buildDetails(index.ir, 'shop.models.Priced', englishLocalizer)).toMatchObject({ kindLabel: 'interface', subclasses: ['shop.models.Product'], status: 'abstract' });
  });

  it('field and module; unknown → null; notes', async () => {
    const { index } = await loadProject(SAMPLE);
    expect(buildDetails(index.ir, 'shop.models.Product.base_price', englishLocalizer)).toMatchObject({ type: 'float', typeInferred: true, fieldScope: 'instance', kindLabel: 'field' });
    expect(buildDetails(index.ir, 'shop.models', englishLocalizer, { notes: new Map([['shop.models', '**md**']]) })).toMatchObject({
      name: 'models.py', kindLabel: 'module', importedBy: ['shop', 'shop.services'], note: '**md**', progress: { implemented: 4, total: 5 },
    });
    expect(buildDetails(index.ir, 'nope', englishLocalizer)).toBeNull();
  });
});
