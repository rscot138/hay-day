import Image from "next/image";
import RoundBale from "@/components/RoundBale";
import { presentingPartnerEnabled } from "@/app/lib/presenting-partner";

export default function HayDaysLoadingScreen({
  message
}: {
  message: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="fixed inset-0 z-[99999] flex items-center justify-center bg-white px-6 font-sans"
    >
      <div className="flex w-full max-w-[420px] flex-col items-center py-8 text-center">
        <div className="mb-[35px] flex flex-col items-center">
          <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-card">
            <RoundBale className="h-12 w-12" />
          </div>
          <h1 className="text-[38px] font-extrabold leading-[1.1] tracking-[-2px] text-primary sm:text-[42px]">
            Hay Days
          </h1>
          <p className="mt-[9px] text-[10px] font-semibold tracking-[2px] text-[#718096]">
            KNOW YOUR WINDOW. MAKE YOUR MOVE.
          </p>
        </div>

        <div
          aria-hidden="true"
          className="h-[3px] w-[120px] overflow-hidden rounded-full bg-[#e7ecf2]"
        >
          <div className="hay-days-progress-bar h-full w-[40%] rounded-full bg-[#183b63]" />
        </div>
        <p className="mt-[15px] text-xs font-medium text-[#718096]">{message}</p>

        {presentingPartnerEnabled && (
          <div className="mt-12 flex w-full flex-col items-center">
            <div aria-hidden="true" className="mb-[23px] h-px w-full max-w-[230px] bg-[#e5eaf0]" />
            <p className="mb-[13px] text-[10px] font-bold tracking-[2.5px] text-[#8491a1]">
              PRESENTED BY
            </p>
            <Image
              src="/assets/new-holland-logo.png"
              alt="New Holland Agriculture"
              width={268}
              height={82}
              priority
              className="block h-auto w-[165px] max-w-[60%] object-contain opacity-[0.88]"
            />
          </div>
        )}
      </div>
    </div>
  );
}
