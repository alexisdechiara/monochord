import { NotFoundView } from "@/components/achordion/not-found-view";
import AppLayout from "./(app)/layout";

/**
 * An address that matches no page. It renders straight under the root
 * layout, so the header, search and footer are brought in here.
 */
export default function NotFound() {
  return (
    <AppLayout>
      <NotFoundView />
    </AppLayout>
  );
}
