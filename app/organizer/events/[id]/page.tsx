import { Suspense } from "react";
import OrganizerEvent from "./organizer-event";

// Server wrapper: reading the route params inside Suspense keeps the production build prerenderable.
export default function OrganizerEventPage({ params }: PageProps<"/organizer/events/[id]">) {
  return (
    <Suspense fallback={<p className="p-6 text-center text-gray-500">جارٍ التحميل…</p>}>
      <WithId params={params} />
    </Suspense>
  );
}

async function WithId({ params }: Pick<PageProps<"/organizer/events/[id]">, "params">) {
  const { id } = await params;
  return <OrganizerEvent id={id} />;
}
