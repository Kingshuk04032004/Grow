import {createServerClient} from '@supabase/ssr';
import {NextResponse,type NextRequest} from 'next/server';
export async function middleware(request:NextRequest){
  if(!process.env.NEXT_PUBLIC_SUPABASE_URL||!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)return NextResponse.next();
  let response=NextResponse.next({request});
  const supabase=createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,{cookies:{getAll:()=>request.cookies.getAll(),setAll(items){items.forEach(({name,value})=>request.cookies.set(name,value));response=NextResponse.next({request});items.forEach(({name,value,options})=>response.cookies.set(name,value,options))}}});
  const {data:{user}}=await supabase.auth.getUser();
  const path=request.nextUrl.pathname,publicAuth=['/login','/signup','/forgot-password','/reset-password'];
  const protectedPage=path==='/'||path.startsWith('/holdings')||path.startsWith('/activity')||path.startsWith('/admin');
  if(protectedPage&&!user){const u=request.nextUrl.clone();u.pathname='/login';return NextResponse.redirect(u)}
  if(user&&publicAuth.includes(path)){const u=request.nextUrl.clone();u.pathname='/';return NextResponse.redirect(u)}
  return response;
}
export const config={matcher:['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)']};
