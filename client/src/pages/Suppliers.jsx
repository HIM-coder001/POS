import Sidebar from '../components/Sidebar';
import TopNav from '../components/TopNav';
import SuppliersSection from './SuppliersSection';

export default function Suppliers() {
  return (
    <div className="flex min-h-screen bg-canvas">
      <Sidebar />
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <TopNav title="Suppliers" />
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 xl:px-8 py-5 space-y-5">
          <SuppliersSection />
        </div>
      </div>
    </div>
  );
}
