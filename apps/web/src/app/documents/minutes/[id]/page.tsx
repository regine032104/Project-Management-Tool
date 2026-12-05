"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useWorkspace } from "@cohivra/shared/react";
import { Minutes } from "@/components/MeetingDocuments";
import { Empty, PageTransition } from "@/components/ui";

export default function MeetingMinutes() {
  const { id } = useParams<{ id: string }>();
  const { data } = useWorkspace();
  const meeting = data.meetings.find((item) => item.id === id);
  return (
    <PageTransition>
      {meeting ? <Minutes key={meeting.id} meeting={meeting} />
        : <Empty icon="documents">This meeting was not found. <Link className="font-semibold text-accent underline" href="/meetings?view=documents">Back to documents</Link></Empty>}
    </PageTransition>
  );
}
