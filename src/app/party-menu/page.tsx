import { redirect } from "next/navigation";
import { fetchPartyMenuSetsAction, getAuthUserAction } from "@/app/actions";
import PartyMenuClient from "./PartyMenuClient";

export const dynamic = 'force-dynamic';

export default async function PartyMenuPage() {
  const user = await getAuthUserAction();
  if (!user) {
    return null;
  }
  if (user.role === 'staff') {
    redirect('/');
  }

  const partyMenuSets = await fetchPartyMenuSetsAction();

  return <PartyMenuClient initialSets={partyMenuSets} />;
}
