import { MoneyRequestsPage } from "@/components/internal/money-requests-page";

export const metadata = { title: "Expense requests" };
export const dynamic = "force-dynamic";

export default async function Page({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  return <MoneyRequestsPage kind="expense-requests" slug={slug} query={query} />;
}
