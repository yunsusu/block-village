// 블록 마을 설정
// supabaseUrl, supabaseAnonKey: Supabase 프로젝트의 Project URL 과 공개 키(publishable 또는 anon).
//   공개 키는 앱 안에 들어가도 괜찮은 키예요. 데이터는 supabase/schema.sql 의 규칙(RLS)이 지켜요.
//   service_role 키나 sb_secret_ 키는 절대 여기에 넣지 마세요.
//   GitHub Secrets(SUPABASE_URL, SUPABASE_ANON_KEY)를 넣어 두면 빌드할 때 이 파일을 그 값으로 다시 써요.
// releasesUrl: 최신 릴리스 페이지. downloadUrl: 누르면 바로 받아지는 최신 설치 파일(이름 고정 복사본).
window.BV_CONFIG = {
  supabaseUrl: 'https://ttrvxojelmxhohuxvrjk.supabase.co',
  supabaseAnonKey: 'sb_publishable_nB7iCtEBTtYUT4NRdhXVrQ_efDPhVYS',
  releasesUrl: 'https://github.com/yunsusu/block-village/releases/latest',
  downloadUrl: 'https://github.com/yunsusu/block-village/releases/latest/download/BlockVillage-setup.exe',
};
