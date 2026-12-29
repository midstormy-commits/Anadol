import { StrictMode, useCallback, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AppContext, api, type Catalog, type App as Ctx } from './ctx.ts';
import { Card, Form, Tabs, Loading, Sheet, money } from './ui.tsx';
import Home from './pages/Home.tsx';
import Business from './pages/Business.tsx';
import Market, { ProductPage } from './pages/Market.tsx';
import Finance from './pages/Finance.tsx';
import TurkeyMap from './pages/Map.tsx';
import { Depot, Contracts, News, Ranking, Profile } from './pages/More.tsx';
import './styles.css';

// İl listesi kayıt ekranında da gerekli olduğundan plaka sırasıyla burada da bulunur.
const PROVINCES = 'Adana,Adıyaman,Afyonkarahisar,Ağrı,Amasya,Ankara,Antalya,Artvin,Aydın,Balıkesir,Bilecik,Bingöl,Bitlis,Bolu,Burdur,Bursa,Çanakkale,Çankırı,Çorum,Denizli,Diyarbakır,Edirne,Elazığ,Erzincan,Erzurum,Eskişehir,Gaziantep,Giresun,Gümüşhane,Hakkari,Hatay,Isparta,Mersin,İstanbul,İzmir,Kars,Kastamonu,Kayseri,Kırklareli,Kırşehir,Kocaeli,Konya,Kütahya,Malatya,Manisa,Kahramanmaraş,Mardin,Muğla,Muş,Nevşehir,Niğde,Ordu,Rize,Sakarya,Samsun,Siirt,Sinop,Sivas,Tekirdağ,Tokat,Trabzon,Tunceli,Şanlıurfa,Uşak,Van,Yozgat,Zonguldak,Aksaray,Bayburt,Karaman,Kırıkkale,Batman,Şırnak,Bartın,Ardahan,Iğdır,Yalova,Karabük,Kilis,Osmaniye,Düzce'.split(',');

function Auth({ onDone }: { onDone: () => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('register');
  const [error, setError] = useState('');
  return (
    <main className="auth">
      <h1>Anadolu Ticaret</h1>
      <p className="muted">81 ilde üret, sat, yatırım yap. Aynı ekonomide gerçek oyuncularla.</p>
      <Card>
        <Tabs tabs={[['register', 'Kayıt ol'], ['login', 'Giriş yap']]} value={mode} onChange={(m) => { setMode(m); setError(''); }} />
        <Form key={mode} submit={mode === 'login' ? 'Giriş yap' : 'Oyuna başla'}
          fields={[
            { name: 'username', label: 'Kullanıcı adı' },
            { name: 'password', label: 'Şifre (en az 8 karakter)', type: 'password' },
            ...(mode === 'register' ? [{ name: 'city', label: 'Merkez iliniz', type: 'select' as const, options: PROVINCES.map((n, i) => [i + 1, n] as [number, string]).sort((a, b) => a[1].localeCompare(b[1], 'tr')), value: 34 }] : []),
          ]}
          onSubmit={async (v) => { try { await api(`/auth/${mode}`, v); onDone(); } catch (e) { setError((e as Error).message); } }} />
        {error && <p className="warn" role="alert">{error}</p>}
      </Card>
    </main>
  );
}

const NAV = [['home', '⌂', 'Ana'], ['business', '▦', 'İşlerim'], ['market', '⇄', 'Pazar'], ['finance', '₺', 'Finans'], ['map', '◎', 'Harita']] as const;
const MORE = [['depot', 'Depo ve lojistik'], ['contracts', 'Sözleşmeler'], ['news', 'Haberler'], ['ranking', 'Sıralamalar'], ['profile', 'Profil']] as const;

function App() {
  const [auth, setAuth] = useState<'loading' | 'out' | 'in' | 'offline'>('loading');
  const [rev, setRev] = useState(0);
  const [cat, setCat] = useState<Catalog>();
  const [me, setMe] = useState<any>();
  const [cities, setCities] = useState<any[]>();
  const [route, setRoute] = useState(location.hash.slice(2) || 'home');
  const [toast, setToast] = useState<{ text: string; bad?: boolean }>();
  const [menu, setMenu] = useState(false);
  const refresh = useCallback(() => setRev((r) => r + 1), []);

  useEffect(() => {
    const onHash = () => { setRoute(location.hash.slice(2) || 'home'); setMenu(false); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [c, m, list] = await Promise.all([api<Catalog>('/catalog'), api('/me'), api<any[]>('/cities')]);
        if (alive) { setCat(c); setMe(m); setCities(list); setAuth('in'); }
      } catch (e) { if (alive) setAuth((e as any).status === 401 ? 'out' : 'offline'); }
    })();
    return () => { alive = false; };
  }, [rev]);

  // Canlı güncelleme: diğer oyuncuların işlemleri ve yeni oyun günü
  useEffect(() => {
    if (auth !== 'in') return;
    let ws: WebSocket, timer: number, closed = false;
    const connect = () => {
      ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
      ws.onmessage = () => { if (!document.hidden) refresh(); };
      ws.onclose = () => { if (!closed) timer = window.setTimeout(() => { refresh(); connect(); }, 4000); };
    };
    connect();
    const visible = () => { if (!document.hidden) refresh(); };
    document.addEventListener('visibilitychange', visible);
    return () => { closed = true; clearTimeout(timer); ws.close(); document.removeEventListener('visibilitychange', visible); };
  }, [auth, refresh]);

  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(undefined), 3500); return () => clearTimeout(t); }, [toast]);

  const ctx = useMemo<Ctx | undefined>(() => cat && me && cities ? {
    cat, me, cities, rev, city: (id) => cities.find((c) => c.id === id),
    go: (p) => { location.hash = '/' + p; },
    act: async (name, body, ok) => {
      try {
        await api(`/act/${name}`, body);
        if (ok) setToast({ text: ok });
        refresh();
        return true;
      } catch (e) { setToast({ text: (e as Error).message, bad: true }); return false; }
    },
  } : undefined, [cat, me, cities, rev, refresh]);

  if (auth === 'out') return <Auth onDone={() => { setAuth('loading'); location.hash = '/home'; refresh(); }} />;
  if (!ctx) return auth === 'offline' ? <main className="auth"><p>Sunucuya ulaşılamıyor.</p><button className="primary" onClick={refresh}>Yeniden dene</button></main> : <Loading />;

  const [page, arg] = route.split('/');
  return (
    <AppContext.Provider value={ctx}>
      <header className="top">
        <div><b>{money(me.worth.cash)}</b><small>Gün {me.day} · {me.season}</small></div>
        <button className="ghost" onClick={() => setMenu(true)} aria-label="Menü">☰ Menü</button>
      </header>
      <main className="page">
        {page === 'business' ? <Business /> : page === 'market' ? (arg ? <ProductPage key={arg} id={arg} /> : <Market />) : page === 'finance' ? <Finance />
          : page === 'map' ? <TurkeyMap /> : page === 'depot' ? <Depot /> : page === 'contracts' ? <Contracts /> : page === 'news' ? <News />
          : page === 'ranking' ? <Ranking /> : page === 'profile' ? <Profile /> : <Home />}
      </main>
      <nav className="bottom">
        {NAV.map(([k, icon, label]) => <a key={k} href={`#/${k}`} aria-current={page === k ? 'page' : undefined}><i>{icon}</i>{label}</a>)}
      </nav>
      {menu && <Sheet title="Menü" onClose={() => setMenu(false)}>{MORE.map(([k, label]) => <button key={k} className="row" onClick={() => { setMenu(false); ctx.go(k); }}>{label}</button>)}</Sheet>}
      {toast && <div className={'toast' + (toast.bad ? ' bad' : '')} role="status">{toast.text}</div>}
    </AppContext.Provider>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
