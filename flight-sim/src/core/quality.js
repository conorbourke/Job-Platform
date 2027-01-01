export const QUALITY = {
  low: { name: 'Low', rank: 0, maxPR: 1, msaa: 0, cloudScale: 0.25, cloudSteps: 26, cloudLight: 3, shadow: 1024, shadowFar: 500, treeDist: 1300, treeDensity: 0.45, buildingDist: 2600, terrainLod: 1.5, traffic: 0.5, rtScale: 0.8, ao: 0, farShadow: 0, farHalf: 2000, rays: 0 },
  medium: { name: 'Medium', rank: 1, maxPR: 1, msaa: 2, cloudScale: 0.34, cloudSteps: 36, cloudLight: 4, shadow: 2048, shadowFar: 700, treeDist: 2200, treeDensity: 0.75, buildingDist: 4000, terrainLod: 1.9, traffic: 0.8, rtScale: 1, ao: 8, farShadow: 2048, farHalf: 2800, rays: 1 },
  high: { name: 'High', rank: 2, maxPR: 1.5, msaa: 4, cloudScale: 0.5, cloudSteps: 48, cloudLight: 5, shadow: 2048, shadowFar: 900, treeDist: 3200, treeDensity: 1, buildingDist: 5600, terrainLod: 2.3, traffic: 1, rtScale: 1, ao: 12, farShadow: 4096, farHalf: 4200, rays: 1 },
  ultra: { name: 'Ultra', rank: 3, maxPR: 2, msaa: 4, cloudScale: 0.6, cloudSteps: 72, cloudLight: 6, shadow: 4096, shadowFar: 1100, treeDist: 4200, treeDensity: 1, buildingDist: 7600, terrainLod: 2.9, traffic: 1, rtScale: 1, ao: 16, farShadow: 4096, farHalf: 4200, rays: 1 },
};
