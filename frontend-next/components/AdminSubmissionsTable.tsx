// Everyone's submissions, for the admin dashboard and the all-submissions page.
import Link from "next/link";
import type { SubmissionOut } from "@/lib/types";
import { fmtDate, languageLabel, scoreText, timeText, VerdictLabel } from "./Verdict";
import { NUM, TD, TH } from "./ui";

export function AdminSubmissionsTable({ subs }: { subs: SubmissionOut[] }) {
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full min-w-[860px] border-collapse text-[15px]">
        <thead>
          <tr>
            <th scope="col" className={TH}>Submission</th>
            <th scope="col" className={TH}>User</th>
            <th scope="col" className={TH}>Problem</th>
            <th scope="col" className={TH}>Language</th>
            <th scope="col" className={TH}>Verdict</th>
            <th scope="col" className={`${TH} text-right`}>Score</th>
            <th scope="col" className={`${TH} text-right`}>Time</th>
            <th scope="col" className={`${TH} text-right`}>Submitted</th>
          </tr>
        </thead>
        <tbody>
          {subs.map((s) => (
            <tr key={s.id} className="border-b border-line">
              <td className={TD}>
                <Link href={`/submission/?id=${s.id}`} className="font-bold">
                  #{s.id}
                </Link>
              </td>
              <td className={TD}>{s.user_id}</td>
              <td className={TD}>
                <Link href={`/problem/?id=${encodeURIComponent(s.problem_id)}`}>{s.problem_id}</Link>
              </td>
              <td className={TD}>{languageLabel(s.language)}</td>
              <td className={TD}>
                <VerdictLabel sub={s} />
              </td>
              <td className={`${TD} ${NUM}`}>{scoreText(s)}</td>
              <td className={`${TD} ${NUM}`}>{timeText(s)}</td>
              <td className={`${TD} whitespace-nowrap text-right`}>
                <time dateTime={s.created_at}>{fmtDate(s.created_at)}</time>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
