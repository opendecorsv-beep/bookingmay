import { fetchChatMessagesAction, getAuthUserAction } from "@/app/actions";
import ChatClient from "./ChatClient";

export const dynamic = 'force-dynamic';

export default async function NvChatPage() {
  const user = await getAuthUserAction();
  if (!user) {
    return null;
  }

  const messages = await fetchChatMessagesAction();

  return <ChatClient initialMessages={messages} initialUser={user} />;
}
