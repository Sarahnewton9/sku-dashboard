import { ShoppingBag, ShoppingCart } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import BuySessionsPanel from "./BuySessionsPanel";
import HandbagBuySessionsPanel from "./HandbagBuySessionsPanel";

/** Keep the existing footwear workflow separate from saved handbag purchases. */
export default function BuySessionsTab() {
  return (
    <Tabs defaultValue="footwear" className="gap-5">
      <TabsList aria-label="Buy session range" className="h-10 w-full max-w-xs">
        <TabsTrigger value="footwear" className="px-4">
          <ShoppingCart className="h-4 w-4" aria-hidden="true" />
          Footwear
        </TabsTrigger>
        <TabsTrigger value="handbags" className="px-4">
          <ShoppingBag className="h-4 w-4" aria-hidden="true" />
          Handbags
        </TabsTrigger>
      </TabsList>
      <TabsContent value="footwear" className="min-w-0">
        <BuySessionsPanel />
      </TabsContent>
      <TabsContent value="handbags" className="min-w-0">
        <HandbagBuySessionsPanel />
      </TabsContent>
    </Tabs>
  );
}
