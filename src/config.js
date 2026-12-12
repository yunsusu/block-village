// 블록 마을 설정
// supabaseUrl, supabaseAnonKey: Supabase 프로젝트의 Settings > API 에 있는 "Project URL" 과 "anon public" 키.
//   비워 두면 갤러리(다른 마을 구경하기) 없이 혼자 쓰는 앱으로 동작해요.
//   anon 키는 공개돼도 괜찮은 키예요. 데이터는 supabase/schema.sql 의 규칙(RLS)이 지켜요.
// releasesUrl: 다운로드 페이지에서 보여줄 최신 설치 파일 주소 (GitHub 릴리스).
window.BV_CONFIG = {
  supabaseUrl: '',
  supabaseAnonKey: '',
  releasesUrl: 'https://github.com/YOUR-GITHUB-ID/block-village/releases/latest',
};
