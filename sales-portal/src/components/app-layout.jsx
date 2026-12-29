import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { BookOpenText, Boxes, ChevronsUpDown, ClipboardList, KeyRound, LayoutDashboard, LogOut, ShoppingCart, Store, Users, Warehouse } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Separator } from "@/components/ui/separator";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { EmptyState } from "@/components/common";
import { DistributorSelect } from "@/components/distributor-picker";
import { useAuth } from "@/lib/auth";
import { initials } from "@/lib/format";

export const NAV = [
  { to: "/", label: "My Distributors", icon: LayoutDashboard, end: true },
  { to: "/orders", label: "Distributor Order", icon: ShoppingCart },
  { to: "/my-orders", label: "My Orders", icon: ClipboardList },
  { to: "/outlet-sales", label: "Outlet Sale", icon: Store },
  { to: "/main-stock", label: "Main Stock", icon: Warehouse },
  { to: "/stock", label: "Distributor Stock", icon: Boxes },
  { to: "/ledger", label: "Distributor Ledger", icon: BookOpenText },
];

function NavItems() {
  const { pathname } = useLocation();
  const { isMobile, setOpenMobile } = useSidebar();
  return (
    <SidebarMenu>
      {NAV.map((item) => {
        const active = item.end ? pathname === item.to : pathname.startsWith(item.to);
        return (
          <SidebarMenuItem key={item.to}>
            <SidebarMenuButton asChild isActive={active} tooltip={item.label} size="lg" className="h-10">
              <NavLink to={item.to} end={item.end} onClick={() => isMobile && setOpenMobile(false)}>
                <item.icon />
                <span>{item.label}</span>
              </NavLink>
            </SidebarMenuButton>
          </SidebarMenuItem>
        );
      })}
    </SidebarMenu>
  );
}

function UserMenu() {
  const { profile, logout } = useAuth();
  const navigate = useNavigate();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <SidebarMenuButton size="lg" className="data-[state=open]:bg-sidebar-accent">
          <Avatar className="size-8 rounded-lg">
            <AvatarFallback className="rounded-lg bg-sidebar-primary font-semibold text-sidebar-primary-foreground">
              {initials(profile?.name)}
            </AvatarFallback>
          </Avatar>
          <div className="grid flex-1 text-left text-sm leading-tight">
            <span className="truncate font-semibold">{profile?.name}</span>
            <span className="truncate font-mono text-xs opacity-70">{profile?.loginId}</span>
          </div>
          <ChevronsUpDown className="ml-auto size-4 opacity-60" />
        </SidebarMenuButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-60" side="top" align="start">
        <DropdownMenuLabel className="font-normal">
          <div className="text-sm font-semibold">{profile?.name}</div>
          <div className="text-xs text-muted-foreground">{profile?.companyName}</div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => navigate("/account")}>
          <KeyRound /> Account & password
        </DropdownMenuItem>
        <DropdownMenuItem variant="destructive" onSelect={logout}>
          <LogOut /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export default function AppLayout() {
  const { profile, distributors, current } = useAuth();
  const { pathname } = useLocation();
  const page = NAV.find((n) => (n.end ? pathname === n.to : pathname.startsWith(n.to)));
  const title = page?.label || (pathname.startsWith("/account") ? "Account" : "");

  return (
    <SidebarProvider>
      <Sidebar collapsible="icon">
        <SidebarHeader>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton size="lg" asChild className="hover:bg-transparent">
                <NavLink to="/">
                  <div className="grid size-8 place-items-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
                    <Boxes className="size-4" />
                  </div>
                  <div className="grid flex-1 text-left leading-tight">
                    <span className="truncate text-sm font-bold tracking-tight">Sales Portal</span>
                    <span className="truncate text-xs opacity-70">{profile?.companyName || "Bawarchee"}</span>
                  </div>
                </NavLink>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarHeader>
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupLabel className="opacity-60">Menu</SidebarGroupLabel>
            <SidebarGroupContent>
              <NavItems />
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
        <SidebarFooter>
          <SidebarMenu>
            <SidebarMenuItem>
              <UserMenu />
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarFooter>
        <SidebarRail />
      </Sidebar>

      <SidebarInset>
        <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b bg-background/80 px-4 backdrop-blur">
          <SidebarTrigger className="-ml-1" />
          <Separator orientation="vertical" className="mr-1 data-[orientation=vertical]:h-4" />
          <span className="text-sm font-medium">{title}</span>
          {distributors.length > 0 && (
            <label className="ml-auto flex min-w-0 items-center gap-2 text-sm">
              <span className="hidden text-muted-foreground sm:inline">Working for</span>
              <DistributorSelect className="max-w-52 sm:max-w-72" />
            </label>
          )}
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 p-4 md:p-6">
          {current || pathname.startsWith("/account") ? (
            <Outlet key={current?.id} />
          ) : (
            <EmptyState icon={Users} title="No distributors yet">
              The company has not assigned you any distributor. Please contact the company.
            </EmptyState>
          )}
        </main>
      </SidebarInset>
    </SidebarProvider>
  );
}
