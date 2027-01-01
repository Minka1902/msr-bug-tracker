import { useState, type FormEvent } from 'react';
import { claimSchema, type ClaimInput } from '@msr/shared/schemas/event';
import type { EventGuest, ShoppingItem } from '@msr/shared/types';
import { Button } from '../../../components/ui/Button';
import { Field } from '../../../components/ui/Field';
import { Input } from '../../../components/ui/Input';
import { Modal } from '../../../components/ui/Modal';
import { OptionPicker } from '../../../components/ui/OptionPicker';

interface ClaimDialogProps {
  item: ShoppingItem;
  guests?: EventGuest[];
  withRecipe?: boolean;
  loading?: boolean;
  onSubmit: (input: ClaimInput) => void;
  onClose: () => void;
}

export function ClaimDialog({ item, guests, withRecipe, loading, onSubmit, onClose }: ClaimDialogProps) {
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = claimSchema.safeParse({ ...(guests && { guestId }), brings, recipeUrl });
    if (parsed.success) onSubmit(parsed.data);
    else setError(parsed.error.issues[0]!.message);
  };

  const [guestId, setGuestId] = useState<string | null>(null);
  const [brings, setBrings] = useState(guests ? '' : (item.claim?.brings ?? ''));
  const [recipeUrl, setRecipeUrl] = useState(guests ? '' : (item.claim?.recipeUrl ?? ''));
  const [error, setError] = useState<string>();

  return (
    <Modal
      open
      onOpenChange={(open) => !open && onClose()}
      size="sm"
      title={guests ? `Who brings ${item.name}?` : `I'll bring ${item.name}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="claim-item" loading={loading} disabled={!!guests && !guestId}>
            Save
          </Button>
        </>
      }
    >
      <form id="claim-item" onSubmit={submit} noValidate className="flex flex-col gap-4">
        {guests && (
          <Field label="Guest">
            <OptionPicker
              aria-label="Guest"
              placeholder="Pick a guest"
              value={guestId}
              onChange={setGuestId}
              options={guests.map((guest) => ({
                value: guest.id,
                label: guest.name,
                description: guest.userId ? undefined : 'No account',
              }))}
              searchable={guests.length > 8}
              className="w-full"
            />
          </Field>
        )}
        <Field label={withRecipe ? 'Dish' : 'Details'} htmlFor="claim-brings">
          <Input
            id="claim-brings"
            value={brings}
            maxLength={120}
            placeholder={withRecipe ? 'Hummus with pine nuts' : 'Color, size or how many'}
            onChange={(event) => setBrings(event.target.value)}
          />
        </Field>
        {withRecipe && (
          <Field
            label="Recipe link"
            htmlFor="claim-recipe"
            hint="Paste a link from Flavor AI or any other site."
            error={error}
          >
            <Input
              id="claim-recipe"
              type="url"
              value={recipeUrl}
              placeholder="https://"
              invalid={!!error}
              onChange={(event) => {
                setRecipeUrl(event.target.value);
                setError(undefined);
              }}
            />
          </Field>
        )}
      </form>
    </Modal>
  );
}
