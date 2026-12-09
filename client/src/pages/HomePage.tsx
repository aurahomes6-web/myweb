import Hero from '@/components/sections/Hero'
import { MarqueeNotifications } from '@/components/sections/MarqueeNotifications'
import PropertiesSection from '@/components/sections/PropertiesSection'
import AddOnsSection from '@/components/sections/AddOnsSection'
import ReviewsSection from '@/components/sections/ReviewsSection'
import FeatureSection from '@/components/sections/FeatureSection'
import CTASection from '@/components/sections/CTASection'

export default function HomePage() {
  return (
    <>
      <Hero />
      <MarqueeNotifications />
      <PropertiesSection />
      <AddOnsSection />
      <ReviewsSection />
      <FeatureSection />
      <CTASection />
    </>
  )
}