import Image from "next/image";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  ArrowRight,
  CircleDot,
  MapPin,
  Menu,
  Tractor,
  Waves,
  Wind
} from "lucide-react";
import RoundBale from "@/components/RoundBale";
import { presentingPartnerEnabled } from "@/app/lib/presenting-partner";

export function generateMetadata(): Metadata {
  if (!presentingPartnerEnabled) {
    return { title: "Hay Days" };
  }

  return {
    title: "New Holland Hay & Forage | Hay Days",
    description:
      "Explore New Holland hay and forage equipment, including mowers, tedders, rakes, and balers."
  };
}

const equipment = [
  {
    name: "Mowers",
    Icon: Tractor,
    art: "bg-[linear-gradient(180deg,#a9d8f3_0%,#e8f4f1_56%,#9ab86d_57%,#6d8d47_100%)]",
    iconColor: "text-[#0757a8]"
  },
  {
    name: "Tedders",
    Icon: Wind,
    art: "bg-[linear-gradient(180deg,#9ed2f0_0%,#f0f3df_56%,#a4bf70_57%,#6c8c42_100%)]",
    iconColor: "text-[#0757a8]"
  },
  {
    name: "Rakes",
    Icon: Waves,
    art: "bg-[linear-gradient(180deg,#acd9ef_0%,#e9f2db_56%,#8ca85d_57%,#55743b_100%)]",
    iconColor: "text-[#0757a8]"
  },
  {
    name: "Balers",
    Icon: CircleDot,
    art: "bg-[linear-gradient(180deg,#9fd2ef_0%,#eff2dc_56%,#a8bd6d_57%,#6a8943_100%)]",
    iconColor: "text-[#0757a8]"
  }
];

export default function NewHollandPage() {
  if (!presentingPartnerEnabled) {
    notFound();
  }

  return (
    <main className="min-h-screen bg-[#f7f5eb] text-[#123f2c]">
      <div className="mx-auto max-w-[1440px] overflow-hidden bg-[#fffdf6] shadow-[0_8px_32px_rgba(27,54,34,0.12)]">
        <header className="relative z-10 flex min-h-[76px] items-center justify-between gap-4 px-5 py-3 sm:px-8 lg:px-10">
          <div className="flex min-w-0 items-center gap-3 sm:gap-5">
            <a href="/" aria-label="Hay Days home" className="flex shrink-0 items-center gap-2.5">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#1f603b] shadow-sm sm:h-11 sm:w-11">
                <RoundBale className="h-9 w-9" />
              </span>
              <span className="text-[17px] font-black tracking-tight sm:text-[20px]">HAY DAYS</span>
            </a>

            <span aria-hidden="true" className="hidden h-8 w-px bg-[#78917f] sm:block" />
            <span className="hidden rounded-full bg-[#ffc928] px-3 py-1.5 text-[10px] font-extrabold tracking-wide text-[#18271b] sm:inline-flex">
              PRESENTING PARTNER
            </span>

            <a
              href="https://www.newholland.com/"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="New Holland Agriculture"
              className="flex shrink-0 items-center gap-2 border-l border-[#78917f] pl-3 text-[#074da5] sm:border-0 sm:pl-0"
            >
              <span aria-hidden="true" className="flex h-8 w-8 items-center justify-center rounded-full bg-[#074da5] text-white">
                <Wind className="h-5 w-5" strokeWidth={2.5} />
              </span>
              <span className="text-[13px] font-black leading-tight tracking-wide sm:text-[18px]">
                NEW HOLLAND
              </span>
            </a>
          </div>

          <details className="group relative shrink-0">
            <summary
              aria-label="Open page navigation"
              className="flex h-10 w-10 cursor-pointer list-none items-center justify-center rounded-lg text-[#174c33] transition hover:bg-[#eaf0e7] [&::-webkit-details-marker]:hidden"
            >
              <Menu className="h-6 w-6" />
            </summary>
            <nav className="absolute right-0 top-12 z-20 min-w-52 rounded-xl border border-[#e5e3d8] bg-[#fffdf6] p-2 shadow-xl">
              <a className="block rounded-lg px-4 py-3 text-sm font-semibold hover:bg-[#f1f3e8]" href="#equipment">
                Hay &amp; forage equipment
              </a>
              <a className="block rounded-lg px-4 py-3 text-sm font-semibold hover:bg-[#f1f3e8]" href="#dealer">
                Find a dealer
              </a>
              <a className="block rounded-lg px-4 py-3 text-sm font-semibold hover:bg-[#f1f3e8]" href="/decision">
                Is today a HayDay?
              </a>
            </nav>
          </details>
        </header>

        <section className="relative isolate flex min-h-[410px] items-center overflow-hidden sm:min-h-[390px] lg:min-h-[450px]">
          <Image
            src="/hero-bg.jpg"
            alt="Blue farm equipment in a cut hay field"
            fill
            priority
            sizes="100vw"
            className="absolute inset-0 -z-20 object-cover object-[58%_72%]"
          />
          <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-r from-[#fffdf6] via-[#fffdf6]/90 to-[#fffdf6]/10 sm:via-[#fffdf6]/75 sm:to-transparent" />
          <div className="mx-auto w-full max-w-[1320px] px-6 py-12 sm:px-10 lg:px-12 lg:py-16">
            <div className="max-w-[590px]">
              <p className="mb-3 text-xs font-extrabold uppercase tracking-[0.18em] text-[#376344]">
                New Holland Hay &amp; Forage
              </p>
              <h1 className="max-w-[560px] text-[2.6rem] font-black leading-[0.99] tracking-[-0.045em] text-[#10442e] sm:text-5xl lg:text-[3.55rem]">
                Make the Most of Your Hay Season
              </h1>
              <p className="mt-4 max-w-[470px] text-base font-medium leading-relaxed text-[#1a281f] sm:text-lg">
                Explore New Holland hay and forage equipment built for the work ahead.
              </p>
              <a
                href="#equipment"
                className="mt-6 inline-flex min-h-12 items-center justify-center gap-3 rounded-full bg-[#17643d] px-6 py-3 text-sm font-bold text-white shadow-[0_5px_12px_rgba(20,68,42,0.2)] transition hover:bg-[#104e30] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#17643d]"
              >
                Explore Hay &amp; Forage Equipment
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </a>
            </div>
          </div>
        </section>

        <section id="equipment" aria-label="Hay and forage equipment" className="px-5 pb-3 pt-4 sm:px-8 sm:pb-5 sm:pt-5 lg:px-10">
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            {equipment.map(({ name, Icon, art, iconColor }) => (
              <article
                key={name}
                className="overflow-hidden rounded-xl border border-[#e9e5d8] bg-[#fffef9] shadow-[0_3px_8px_rgba(36,55,34,0.12)] transition duration-200 hover:-translate-y-0.5 hover:shadow-[0_7px_16px_rgba(36,55,34,0.16)]"
              >
                <div className={`relative flex h-[112px] items-center justify-center overflow-hidden sm:h-[145px] ${art}`}>
                  <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[3px] bg-white/40" />
                  <Icon
                    className={`relative h-[70px] w-[90px] drop-shadow-[0_4px_2px_rgba(255,255,255,0.5)] sm:h-[92px] sm:w-[112px] ${iconColor}`}
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                </div>
                <h2 className="px-3 py-2.5 text-center text-base font-extrabold tracking-tight sm:py-3 sm:text-lg">
                  {name}
                </h2>
              </article>
            ))}
          </div>
        </section>

        <section
          id="dealer"
          className="mx-5 mb-5 mt-1 flex flex-col gap-4 rounded-2xl bg-[#f4efd6] px-5 py-5 sm:mx-8 sm:mb-8 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:mx-10 lg:px-7"
        >
          <div className="flex items-start gap-4">
            <MapPin className="mt-0.5 h-9 w-9 shrink-0 fill-[#17643d] text-[#17643d]" aria-hidden="true" />
            <div>
              <h2 className="text-lg font-extrabold leading-tight sm:text-xl">
                Ready for your next hay season?
              </h2>
              <p className="mt-1 max-w-[570px] text-sm leading-relaxed text-[#274a36] sm:text-base">
                Find a New Holland dealer near you and explore equipment options for your operation.
              </p>
            </div>
          </div>
          <a
            href="https://www.google.com/maps/search/New+Holland+dealer+near+me/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 shrink-0 items-center justify-center gap-3 rounded-full bg-[#17643d] px-5 py-3 text-sm font-bold text-white shadow-md transition hover:bg-[#104e30] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#17643d] sm:px-6"
          >
            Find a New Holland Dealer
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </a>
        </section>
      </div>
    </main>
  );
}
