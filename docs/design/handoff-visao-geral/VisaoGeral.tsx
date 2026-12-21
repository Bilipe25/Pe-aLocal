// Referência de implementação — Visão geral (celular e computador)
// Next.js (App Router) + Tailwind. Cores via variáveis de tokens.css.
// Os dados vêm das mesmas fontes que a tela atual já usa; troque os elementos marcados com "→"
// pelos componentes existentes (Button, Card, StatusBadge, navegação, sidebar).
"use client";

import Link from "next/link";
import {
  Inbox, Flame, Bike, ArrowRight, ChevronDown, Clock, UtensilsCrossed, Star, CircleCheck,
  NotebookPen, CirclePlus, ChefHat, ExternalLink, Copy, MessageCircle, QrCode, Play, ShoppingBag,
} from "lucide-react";
import { useState } from "react";

type Pendencia = { tipo: "pedidos24h" | "esgotado" | "avaliacao"; titulo: string; desc: string; acao: string; href?: string; onAcao?: () => void };
type Dados = {
  aberta: boolean;
  fechamentoTexto?: string;          // "fecha amanhã às 00:00"
  fila: { aguardando: number; preparo: number; prontos: number };
  pendencias: Pendencia[];
  hoje: { pedidos: number; concluidos: number; vendas: string; ticket: string | null };
  avaliacoes: { media: string; total30d: number; ultima?: { pedido: string; cliente: string; texto: string; nota: number } };
  linkCardapio: string;
  esgotados: number;
};

export default function VisaoGeral({ d }: { d: Dados }) {
  return (
    <div className="mx-auto flex max-w-[1280px] flex-col gap-5 px-4 pb-24 pt-4 lg:px-8 lg:pb-12 lg:pt-7">
      {/* Cabeçalho */}
      <header className="flex flex-wrap items-end gap-4">
        <div className="flex-1 basis-[360px]">
          <h1 className="font-[Newsreader] text-[30px] font-semibold leading-9 lg:text-[36px] lg:leading-[44px]">Visão geral</h1>
          <p className="mt-0.5 text-[13px] text-[var(--tx2)] lg:text-[15px]">sábado, 19 de dezembro · 12:51</p>
        </div>
        <div className="hidden gap-2 lg:flex">
          <Btn variant="secondary" icon={<ExternalLink size={18} />}>Ver cardápio</Btn>
          <Btn icon={<CirclePlus size={18} />}>Novo pedido no PDV</Btn>
        </div>
      </header>

      <div className="flex flex-wrap items-start gap-[14px] lg:gap-5">
        <div className="flex min-w-0 flex-[2_1_560px] flex-col gap-[14px] lg:gap-5">
          <OperationHero d={d} />
          <div className="lg:hidden"><TodoList itens={d.pendencias} /></div>
          <StatGrid hoje={d.hoje} />
          <Shortcuts esgotados={d.esgotados} />
        </div>
        <div className="flex min-w-0 flex-[1_1_340px] flex-col gap-[14px] lg:gap-5">
          <div className="hidden lg:block"><TodoList itens={d.pendencias} /></div>
          <ReviewSummary a={d.avaliacoes} />
          <ShareLink link={d.linkCardapio} />
        </div>
      </div>
    </div>
  );
}

/* ---------- Operação agora ---------- */
function OperationHero({ d }: { d: Dados }) {
  const { aguardando, preparo, prontos } = d.fila;
  const frase = !d.aberta ? "Tudo em dia por aqui"
    : aguardando === 0 ? "Nenhum pedido esperando"
    : `${aguardando} ${aguardando === 1 ? "pedido esperando" : "pedidos esperando"} você`;
  return (
    <section aria-label="Operação agora" className="relative overflow-hidden rounded-[14px] bg-[var(--side)] px-4 pb-4 pt-[18px] text-white lg:p-6">
      <ShoppingBag aria-hidden size={220} strokeWidth={1} className="pointer-events-none absolute -right-12 -top-10 text-white/5" />
      <div className="relative flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-1.5 text-sm">
            {d.aberta ? (
              <>
                <span className="size-2.5 rounded-full bg-[#7FD3A0] motion-safe:animate-[pl-pulse_2s_ease-out_infinite]" />
                <b>Recebendo pedidos</b><span className="text-[#B9CEC4]">· {d.fechamentoTexto}</span>
              </>
            ) : (
              <>
                <span className="size-2.5 rounded-full bg-[#B9CEC4]" />
                <b>Loja fechada</b><span className="text-[#B9CEC4]">· clientes veem o cardápio, mas não pedem</span>
              </>
            )}
          </p>
          <h2 className="mt-2.5 font-[Newsreader] text-[28px] font-semibold leading-[34px] tracking-[-0.3px] lg:text-[34px] lg:leading-10">{frase}</h2>
        </div>
        {/* → abre o mesmo menu de status do topo */}
        <button className="hidden h-11 items-center gap-1.5 rounded-[10px] border border-white/20 px-3 text-sm font-semibold lg:flex">
          Mudar status <ChevronDown size={16} />
        </button>
      </div>

      {d.aberta && (
        <div className="mt-4 flex gap-2">
          <PipelineTile label="Aguardando" n={aguardando} icon={<Inbox size={18} />} href="/pedidos?status=aguardando" hot={aguardando > 0} />
          <PipelineTile label="Em preparo" n={preparo} icon={<Flame size={18} />} href="/pedidos?status=preparo" />
          <PipelineTile label="Prontos ou em rota" n={prontos} icon={<Bike size={18} />} href="/pedidos?status=prontos" />
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2.5">
        {d.aberta ? (
          <Link href="/pedidos" className="flex h-[52px] w-full items-center justify-center gap-2.5 rounded-[10px] bg-[var(--or)] px-[18px] text-[15px] font-semibold text-white hover:bg-[var(--or2)] lg:w-auto">
            Abrir central de pedidos <ArrowRight size={18} strokeWidth={2.2} />
          </Link>
        ) : (
          <button className="flex h-[52px] w-full items-center justify-center gap-2 rounded-[10px] bg-[var(--or)] px-[18px] text-[15px] font-semibold text-white lg:w-auto">
            <Play size={20} /> Abrir a loja agora
          </button>
        )}
        {d.aberta && <span className="hidden text-[13px] text-[#B9CEC4] lg:inline">Toque no card para filtrar a central.</span>}
      </div>
    </section>
  );
}

function PipelineTile({ label, n, icon, href, hot = false }: { label: string; n: number; icon: React.ReactNode; href: string; hot?: boolean }) {
  return (
    <Link href={href} aria-label={`${label}: ${n}`}
      className={`flex min-h-[104px] min-w-0 flex-1 flex-col gap-0.5 rounded-[14px] p-3 lg:min-h-32 ${hot ? "bg-white text-[#A2320B]" : "border border-white/12 bg-white/8 text-white"}`}>
      {/* Celular: número + ícone; computador: ícone + rótulo em cima */}
      <span className="flex items-center justify-between lg:hidden"><span className="text-[34px] font-bold leading-[38px]">{n}</span><span className="opacity-80">{icon}</span></span>
      <span className="text-xs font-semibold leading-[15px] lg:order-first lg:flex lg:items-center lg:gap-1.5 lg:text-[13px]">
        <span className="hidden lg:inline">{icon}</span>{label}
      </span>
      <span className="hidden text-[40px] font-bold leading-[44px] lg:block">{n}</span>
      {hot ? <span className="mt-auto flex items-center gap-1 text-xs font-bold">Aceitar <ArrowRight size={13} strokeWidth={2.4} /></span>
           : <span className="mt-auto hidden text-xs text-[#B9CEC4] lg:block">Nada agora</span>}
    </Link>
  );
}

/* ---------- Precisa de atenção ---------- */
const TOM = {
  pedidos24h: { icon: Clock, cls: "bg-[var(--waB)] text-[var(--wa)]" },
  esgotado: { icon: UtensilsCrossed, cls: "bg-[var(--waB)] text-[var(--wa)]" },
  avaliacao: { icon: Star, cls: "bg-[var(--inB)] text-[var(--in)]" },
};
function TodoList({ itens }: { itens: Pendencia[] }) {
  if (!itens.length) {
    return (
      <Card>
        <div className="flex items-center gap-3 p-4">
          <span className="grid size-10 place-items-center rounded-[10px] bg-[var(--okB)] text-[var(--ok)]"><CircleCheck size={22} /></span>
          <span><b className="block text-[15px]">Nada pendente</b><span className="text-[13px] text-[var(--tx2)]">Pedidos, cardápio e avaliações estão em dia.</span></span>
        </div>
      </Card>
    );
  }
  return (
    <Card>
      <div className="flex items-center gap-2 px-4 pb-2.5 pt-3.5">
        <h2 className="flex-1 text-[17px] font-bold">Precisa de atenção</h2>
        <span className="rounded-full bg-[var(--waB)] px-2 py-0.5 text-xs font-semibold text-[var(--wa)]">{itens.length} {itens.length === 1 ? "item" : "itens"}</span>
      </div>
      <ul className="border-t border-[var(--bd2)]">
        {itens.map((p, i) => {
          const T = TOM[p.tipo];
          return (
            <li key={i} className={`flex min-h-[72px] items-center gap-3 py-2.5 pl-3.5 pr-3 ${i ? "border-t border-[var(--bd2)]" : ""}`}>
              <span className={`grid size-10 shrink-0 place-items-center rounded-[10px] ${T.cls}`}><T.icon size={20} strokeWidth={1.75} /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold leading-5">{p.titulo}</span>
                <span className="mt-0.5 block text-[13px] leading-[18px] text-[var(--tx2)]">{p.desc}</span>
              </span>
              <Btn variant="secondary" small onClick={p.onAcao} href={p.href}>{p.acao}</Btn>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

/* ---------- Hoje ---------- */
function StatGrid({ hoje }: { hoje: Dados["hoje"] }) {
  const stats = [
    { l: "Pedidos", v: String(hoje.pedidos), s: "criados hoje" },
    { l: "Concluídos", v: String(hoje.concluidos), s: "entregues ou retirados" },
    { l: "Vendas", v: hoje.vendas, s: "pedidos concluídos" },
    { l: "Ticket médio", v: hoje.ticket ?? "—", s: hoje.ticket ? "por pedido" : "aparece com o 1º pedido", mute: !hoje.ticket },
  ];
  return (
    <Card>
      <div className="flex items-start gap-2 px-4 pb-3 pt-3.5">
        <div className="flex-1"><h2 className="text-[17px] font-bold">Hoje</h2><p className="mt-0.5 text-[13px] text-[var(--tx2)]">Pedidos criados no dia local desta unidade.</p></div>
        <Link href="/relatorios" className="flex h-11 items-center px-1 text-sm font-semibold text-[var(--orT)]">Relatórios</Link>
      </div>
      <div className="grid grid-cols-2 border-t border-[var(--bd2)] lg:grid-cols-4">
        {stats.map((s, i) => (
          <div key={s.l} className={`flex flex-col gap-0.5 px-4 py-3.5 ${i % 2 ? "border-l" : ""} ${i >= 2 ? "border-t lg:border-t-0" : ""} ${i === 2 ? "lg:border-l" : ""} border-[var(--bd2)]`}>
            <span className="text-[13px] text-[var(--tx2)]">{s.l}</span>
            <span className={`text-[26px] font-bold leading-8 ${s.mute ? "text-[var(--tx3)]" : ""}`}>{s.v}</span>
            <span className="text-xs text-[var(--tx2)]">{s.s}</span>
          </div>
        ))}
      </div>
      <div className="flex items-center gap-3 border-t border-[var(--bd2)] bg-[var(--orS)] px-4 py-3">
        <NotebookPen size={22} className="text-[var(--orT)]" />
        <span className="flex-1 text-[13px] leading-[18px] text-[var(--tx2)]"><b className="font-semibold text-[var(--tx)]">Resumo do dia com IA</b><br />Lê seus números de hoje e da semana e mostra o que importa em 3 pontos.</span>
        <Btn variant="soft" small>Resumir</Btn>
      </div>
    </Card>
  );
}

/* ---------- Atalhos ---------- */
function Shortcuts({ esgotados }: { esgotados: number }) {
  const items = [
    { icon: CirclePlus, l: "Novo pedido", s: "PDV", href: "/pdv" },
    { icon: ChefHat, l: "Cozinha", s: "Tela da cozinha", href: "/cozinha" },
    { icon: UtensilsCrossed, l: "Produtos", s: esgotados ? `${esgotados} esgotado${esgotados > 1 ? "s" : ""}` : "Cardápio", href: "/catalogo/produtos", warn: esgotados > 0 },
    { icon: ExternalLink, l: "Ver cardápio", s: "Como o cliente vê", href: "#" },
  ];
  return (
    <section>
      <h2 className="mb-2.5 ml-0.5 text-[17px] font-bold">Atalhos</h2>
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        {items.map((it) => (
          <Link key={it.l} href={it.href} className="flex min-h-24 flex-col gap-2 rounded-[14px] border border-[var(--bd)] bg-[var(--card)] p-3.5">
            <span className="grid size-9 place-items-center rounded-[10px] bg-[var(--bg3)]"><it.icon size={20} strokeWidth={1.75} /></span>
            <span><span className="block text-[15px] font-semibold">{it.l}</span>
              <span className={`block text-xs ${it.warn ? "font-semibold text-[var(--wa)]" : "text-[var(--tx2)]"}`}>{it.s}</span></span>
          </Link>
        ))}
      </div>
    </section>
  );
}

/* ---------- Avaliações ---------- */
function Stars({ n = 5, size = 14 }: { n?: number; size?: number }) {
  return (
    <span role="img" aria-label={`${n} de 5 estrelas`} className="inline-flex gap-px text-[#F0A500]">
      {Array.from({ length: n }).map((_, i) => <Star key={i} size={size} fill="currentColor" />)}
    </span>
  );
}
function ReviewSummary({ a }: { a: Dados["avaliacoes"] }) {
  return (
    <Card pad>
      <div className="mb-3 flex items-center gap-2"><h2 className="flex-1 text-[17px] font-bold">Avaliações</h2><Link href="/avaliacoes" className="text-sm font-semibold text-[var(--orT)]">Ver todas</Link></div>
      {a.total30d === 0 ? (
        <p className="text-sm text-[var(--tx2)]">Ainda sem avaliações. Elas aparecem aqui depois dos primeiros pedidos.</p>
      ) : (
        <>
          <div className="flex items-center gap-3.5">
            <span className="font-[Newsreader] text-[44px] font-semibold leading-[48px]">{a.media}</span>
            <span className="flex flex-col gap-1"><Stars size={16} /><span className="text-[13px] text-[var(--tx2)]">{a.total30d} avaliação nos últimos 30 dias</span></span>
          </div>
          {a.ultima && (
            <div className="mt-3.5 rounded-[10px] bg-[var(--bg3)] px-3.5 py-3">
              <div className="flex items-center gap-1.5 text-[13px] font-semibold"><Stars n={a.ultima.nota} size={12} />Pedido {a.ultima.pedido} · {a.ultima.cliente}</div>
              <p className="mt-1.5 text-[15px] leading-[22px]">“{a.ultima.texto}”</p>
            </div>
          )}
          <button className="mt-1.5 flex h-11 items-center gap-2 px-1 text-sm font-semibold text-[var(--orT)]"><NotebookPen size={18} /> Responder com IA</button>
        </>
      )}
    </Card>
  );
}

/* ---------- Divulgue ---------- */
function ShareLink({ link }: { link: string }) {
  const [copiado, setCopiado] = useState(false);
  return (
    <Card pad>
      <h2 className="text-[17px] font-bold">Divulgue seu cardápio</h2>
      <p className="mb-3 mt-0.5 text-[13px] leading-[18px] text-[var(--tx2)]">Mande no WhatsApp, coloque no Instagram ou imprima o QR Code.</p>
      <div className="flex h-12 items-center gap-2 rounded-[10px] border border-[var(--bd)] bg-[var(--bg3)] pl-3.5 pr-1">
        <span className="min-w-0 flex-1 truncate text-[15px]">{link}</span>
        <Btn variant="secondary" small icon={<Copy size={18} />} onClick={() => { navigator.clipboard.writeText(link); setCopiado(true); setTimeout(() => setCopiado(false), 2000); }}>
          {copiado ? "Copiado" : "Copiar"}
        </Btn>
      </div>
      <div className="mt-2.5 flex gap-2">
        <Btn variant="secondary" icon={<MessageCircle size={18} />} href={`https://wa.me/?text=${encodeURIComponent(link)}`} className="flex-[1.4]">Enviar no WhatsApp</Btn>
        <Btn variant="secondary" icon={<QrCode size={18} />} className="flex-1">QR Code</Btn>
      </div>
    </Card>
  );
}

/* ---------- Átomos (→ substitua pelos do projeto) ---------- */
function Card({ children, pad = false }: { children: React.ReactNode; pad?: boolean }) {
  return <section className={`overflow-hidden rounded-[14px] border border-[var(--bd)] bg-[var(--card)] ${pad ? "p-4" : ""}`}>{children}</section>;
}
function Btn({ children, variant = "primary", icon, small, onClick, href, className = "" }:
  { children: React.ReactNode; variant?: "primary" | "secondary" | "soft"; icon?: React.ReactNode; small?: boolean; onClick?: () => void; href?: string; className?: string }) {
  const v = { primary: "bg-[var(--or)] text-white border-0 hover:bg-[var(--or2)]", secondary: "bg-[var(--card)] border border-[var(--bd)]", soft: "bg-[var(--card)] text-[var(--orT)] border border-[var(--orS2)]" }[variant];
  const cls = `inline-flex h-11 items-center justify-center gap-2 whitespace-nowrap rounded-[10px] ${small ? "px-3.5 text-sm" : "px-[18px] text-[15px]"} font-semibold ${v} ${className}`;
  return href ? <a href={href} className={cls}>{icon}{children}</a> : <button onClick={onClick} className={cls}>{icon}{children}</button>;
}
