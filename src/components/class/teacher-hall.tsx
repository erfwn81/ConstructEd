"use client";

import { useClassSnapshot } from "@/data/class-data-context.tsx";
import { peopleCount } from "./words.ts";

/** The blue part for a teacher: what they are part of here, and what stays with the students. */
export function TeacherHall() {
  const { course, me } = useClassSnapshot();
  return (
    <section
      aria-label="Lecture hall"
      className="surface-deep shrink-0 px-4 pt-3 pb-11 sm:px-6 short:pt-1.5 short:pb-9 writing:hidden lg:flex lg:min-h-0 lg:flex-col lg:overflow-y-auto lg:px-10 lg:pt-8 lg:pb-10"
    >
      <header className="mb-3 flex items-baseline justify-between gap-3">
        <h1 className="text-xl leading-tight font-extrabold lg:text-3xl">{course.name}</h1>
        <p className="shrink-0 text-[15px] text-pale">{peopleCount(course.people)}</p>
      </header>
      <div className="lg:my-auto lg:max-w-xl lg:py-6">
        <h2 className="text-[1.35rem] leading-[1.2] font-extrabold lg:text-4xl">You&apos;re here as {me.name}</h2>
        <p className="mt-2 leading-snug lg:mt-4 lg:text-lg">
          The class sees your name with a Teacher label, and that you joined. You can read and write here from that
          moment on.
        </p>
        <p className="mt-2 leading-snug text-pale lg:mt-3 lg:text-lg">
          Study groups, private messages and who is behind a nickname stay with the students. Rowmate doesn&apos;t show
          them to you.
        </p>
      </div>
    </section>
  );
}
