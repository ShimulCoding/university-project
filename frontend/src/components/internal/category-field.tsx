import { Field } from "@/components/ui/field";
import { Input, type InputProps } from "@/components/ui/input";

/** Offers the budget's own categories, so spending can be compared with the plan. */
export function CategoryField({ categories, ...props }: { categories: string[] } & Omit<InputProps, "name" | "list" | "required">) {
  return (
    <Field label="Category" description={categories.length > 0 ? "Choose one from the budget where it fits." : undefined}>
      <Input name="category" list="money-categories" minLength={2} maxLength={80} placeholder={categories[0] ?? "Venue"} required {...props} />
      <datalist id="money-categories">
        {categories.map((category) => <option key={category} value={category} />)}
      </datalist>
    </Field>
  );
}
