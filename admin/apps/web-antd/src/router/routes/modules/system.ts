import type { RouteRecordRaw } from 'vue-router';

import { $t } from '#/locales';

const routes: RouteRecordRaw[] = [
  {
    name: 'Scenes',
    path: '/scenes',
    component: () => import('#/views/scenes/index.vue'),
    meta: {
      icon: 'lucide:image',
      title: $t('page.scenes.title'),
    },
  },
  {
    name: 'SceneDetail',
    path: '/scenes/:id',
    component: () => import('#/views/scenes/detail.vue'),
    meta: {
      title: $t('page.scenes.detail.title'),
      hideInMenu: true,
    },
  },
  {
    meta: {
      icon: 'lucide:map-pinned',
      title: '景点管理',
    },
    name: 'SceneManagement',
    path: '/scene-management',
    children: [
      {
        name: 'SceneSpots',
        path: 'scene-spots',
        component: () => import('#/views/scene-spots/index.vue'),
        meta: {
          icon: 'lucide:map-pinned',
          title: $t('page.sceneSpots.title'),
        },
      },
      {
        name: 'HotSpots',
        path: 'hot-spots',
        component: () => import('#/views/scene-spots/hot-spots.vue'),
        meta: {
          icon: 'lucide:star',
          title: '热门景点',
        },
      },
      {
        name: 'FeaturedSpots',
        path: 'featured-spots',
        component: () => import('#/views/scene-spots/featured-spots.vue'),
        meta: {
          icon: 'lucide:award',
          title: '精选景点',
        },
      },
      {
        name: 'SceneSpotCategories',
        path: 'categories',
        component: () => import('#/views/scene-spot-categories/index.vue'),
        meta: {
          icon: 'lucide:tag',
          title: $t('page.sceneSpotCategories.title'),
        },
      },
      {
        name: 'MultiuserScenes',
        path: 'multiuser-scenes',
        component: () => import('#/views/multiuser-scenes/index.vue'),
        meta: {
          icon: 'lucide:network',
          title: '多人在线管理',
        },
      },
    ],
  },
  {
    name: 'SceneSpotComments',
    path: '/scene-spot-comments',
    component: () => import('#/views/scene-spot-comments/index.vue'),
    meta: {
      icon: 'lucide:message-square',
      title: '留言管理',
    },
  },
  {
    name: 'SceneSpotCommentsBySceneSpot',
    path: '/scene-spots/:sceneSpotId/comments',
    component: () => import('#/views/scene-spot-comments/index.vue'),
    meta: {
      title: '景点留言',
      hideInMenu: true,
    },
  },
  {
    name: 'SceneSpotDetail',
    path: '/scene-spots/:id',
    component: () => import('../../../views/scene-spots/detail.vue'),
    meta: {
      title: $t('page.sceneSpots.detail.title'),
      hideInMenu: true,
    },
  },
  {
    meta: {
      icon: 'lucide:folder-kanban',
      order: 11,
      title: $t('page.project.title'),
    },
    name: 'Project',
    path: '/projects',
    children: [
      {
        name: 'ProjectIndex',
        path: '',
        component: () => import('#/views/user-projects/index.vue'),
        meta: {
          icon: 'lucide:folder-kanban',
          title: $t('page.project.index.title'),
        },
      },
      {
        name: 'ProjectDetail',
        path: 'detail/:userId/:projectId',
        component: () => import('#/views/user-projects/detail.vue'),
        meta: {
          title: $t('page.project.detail.title'),
          hideInMenu: true,
        },
      },
      {
        name: 'ProjectCategories',
        path: 'categories',
        component: () => import('#/views/user-projects/categories.vue'),
        meta: {
          icon: 'lucide:folder-tree',
          title: $t('page.project.categories.title'),
        },
      },
    ],
  },
  {
    name: 'Products',
    path: '/products',
    meta: {
      icon: 'lucide:shopping-cart',
      title: $t('page.products.title'),
    },
    children: [
      {
        name: 'ProductsIndex',
        path: '',
        component: () => import('#/views/products/index.vue'),
        meta: {
          icon: 'lucide:shopping-cart',
          title: $t('page.products.index.title'),
        },
      },
      {
        name: 'ProductsCategories',
        path: 'categories',
        component: () => import('#/views/products/categories.vue'),
        meta: {
          icon: 'lucide:tag',
          title: $t('page.products.categories.title'),
        },
      },
    ],
  },
  {
    name: 'ControllableAssets',
    path: '/controllable-assets',
    meta: {
      icon: 'lucide:package',
      title: '可控资产管理',
    },
    children: [
      {
        name: 'ControllableAssetsIndex',
        path: '',
        component: () => import('#/views/controllable-assets/index.vue'),
        meta: {
          icon: 'lucide:package',
          title: '可控资产管理',
        },
      },
      {
        name: 'UserControllableAssets',
        path: 'user-controllable-assets',
        component: () =>
          import('#/views/controllable-assets/user-controllable-assets.vue'),
        meta: {
          icon: 'lucide:car-front',
          title: '用户可控资产',
        },
      },
    ],
  },
  {
    name: 'Skins',
    path: '/skins',
    meta: {
      icon: 'lucide:shirt',
      title: '皮肤管理',
    },
    children: [
      {
        name: 'SkinsIndex',
        path: '',
        component: () => import('#/views/skins/index.vue'),
        meta: {
          icon: 'lucide:shirt',
          title: '皮肤管理',
        },
      },
      {
        name: 'SkinCategories',
        path: 'categories',
        component: () => import('#/views/skins/categories.vue'),
        meta: {
          icon: 'lucide:tags',
          title: '皮肤分类',
        },
      },
      {
        name: 'UserSkins',
        path: 'user-skins',
        component: () => import('#/views/skins/user-skins.vue'),
        meta: {
          icon: 'lucide:users',
          title: '用户皮肤',
        },
      },
    ],
  },
  {
    name: 'Coupons',
    path: '/coupons',
    meta: {
      icon: 'lucide:ticket',
      title: $t('page.coupons.title'),
    },
    children: [
      {
        name: 'CouponTemplates',
        path: '',
        component: () => import('#/views/coupons/templates.vue'),
        meta: {
          icon: 'lucide:ticket',
          title: $t('page.coupons.index.title'),
        },
      },
      {
        name: 'CouponTypes',
        path: 'types',
        component: () => import('#/views/coupons/types.vue'),
        meta: {
          icon: 'lucide:tags',
          title: $t('page.coupons.types.title'),
        },
      },
      {
        name: 'UserCoupons',
        path: 'user-coupons',
        component: () => import('#/views/coupons/players.vue'),
        meta: {
          icon: 'lucide:ticket-check',
          title: '玩家卡券',
        },
      },
    ],
  },
  {
    name: 'Orders',
    path: '/orders',
    meta: {
      icon: 'lucide:package',
      title: $t('page.orders.title'),
    },
    children: [
      {
        name: 'OrdersIndex',
        path: '',
        component: () => import('#/views/orders/index.vue'),
        meta: {
          icon: 'lucide:package',
          title: $t('page.orders.title'),
        },
      },
      {
        name: 'OrderDetail',
        path: ':id',
        component: () => import('#/views/orders/detail.vue'),
        meta: {
          title: '订单详情',
          hideInMenu: true,
        },
      },
      {
        name: 'UserOrders',
        path: 'user-orders',
        component: () => import('#/views/orders/user-orders.vue'),
        meta: {
          icon: 'lucide:users',
          title: '用户订单',
        },
      },
    ],
  },
  {
    name: 'BusinessOrders',
    path: '/business-orders',
    meta: {
      icon: 'lucide:briefcase-business',
      title: '商业管理',
    },
    children: [
      {
        name: 'BusinessOrdersIndex',
        path: '',
        component: () => import('#/views/business-orders/index.vue'),
        meta: {
          icon: 'lucide:briefcase-business',
          title: '商业订单管理',
        },
      },
      {
        name: 'BusinessOrderDetail',
        path: ':id',
        component: () => import('#/views/business-orders/detail.vue'),
        meta: {
          title: '商业订单详情',
          hideInMenu: true,
        },
      },
    ],
  },
  {
    name: 'Users',
    path: '/users',
    component: () => import('#/views/users/index.vue'),
    meta: {
      icon: 'lucide:users',
      title: $t('page.system.users'),
    },
  },
  {
    name: 'UserDetail',
    path: '/users/:id',
    component: () => import('#/views/users/detail.vue'),
    meta: {
      title: '用户详情',
      hideInMenu: true,
    },
  },
  {
    name: 'PunchRecords',
    path: '/punch-records',
    meta: {
      icon: 'lucide:map-pin',
      title: $t('page.punchRecords.title'),
    },
    children: [
      {
        name: 'PunchRecordsIndex',
        path: '',
        component: () => import('#/views/punch-records/index.vue'),
        meta: {
          icon: 'lucide:map-pin',
          title: $t('page.punchRecords.title'),
        },
      },
      {
        name: 'UserPunchRecords',
        path: 'user-punch-records',
        component: () => import('#/views/punch-records/user-punch-records.vue'),
        meta: {
          icon: 'lucide:users',
          title: '用户打卡记录',
        },
      },
    ],
  },
  {
    name: 'TravelRecords',
    path: '/travel-records',
    component: () => import('#/views/travel-records/index.vue'),
    meta: {
      icon: 'lucide:route',
      title: $t('page.travelRecords.title'),
    },
    children: [
      {
        name: 'UserTravelRecords',
        path: 'user-travel-records',
        component: () =>
          import('#/views/travel-records/user-travel-records.vue'),
        meta: {
          icon: 'lucide:users',
          title: '用户游历记录',
        },
      },
    ],
  },
  {
    name: 'Medals',
    path: '/medals',
    meta: {
      icon: 'lucide:medal',
      title: '勋章管理',
    },
    children: [
      {
        name: 'MedalsIndex',
        path: '',
        component: () => import('#/views/medals/index.vue'),
        meta: {
          icon: 'lucide:medal',
          title: '勋章列表',
        },
      },
      {
        name: 'UserMedals',
        path: 'user-medals',
        component: () => import('#/views/medals/user-medals.vue'),
        meta: {
          icon: 'lucide:users',
          title: '用户勋章',
        },
      },
    ],
  },
  {
    name: 'PunchRecordDetail',
    path: '/punch-records/:id',
    component: () => import('#/views/punch-records/detail.vue'),
    meta: {
      title: '打卡记录详情',
      hideInMenu: true,
    },
  },
  {
    name: 'TravelRecordDetail',
    path: '/travel-records/:id',
    component: () => import('#/views/travel-records/detail.vue'),
    meta: {
      title: '游历记录详情',
      hideInMenu: true,
    },
  },
  {
    name: 'Resources',
    path: '/resources',
    meta: {
      icon: 'lucide:database',
      title: $t('page.resources.title'),
    },
    children: [
      {
        name: 'StreamedTerrain',
        path: '/resources/streamed-terrain',
        component: () => import('#/views/resources/streamed-terrain.vue'),
        meta: {
          icon: 'lucide:mountain',
          title: '流式地形',
        },
      },
      {
        name: 'ResourcesIndex',
        path: '',
        component: () => import('#/views/resources/index.vue'),
        meta: {
          icon: 'lucide:database',
          title: $t('page.resources.index.title'),
        },
      },
      {
        name: 'ResourcesTags',
        path: 'tags',
        component: () => import('#/views/resources/tags.vue'),
        meta: {
          icon: 'lucide:tag',
          title: $t('page.resources.tags.title'),
        },
      },
      {
        name: 'ResourcesSeries',
        path: 'series',
        component: () => import('#/views/resources/series.vue'),
        meta: {
          icon: 'lucide:archive',
          title: $t('page.resources.series.title'),
        },
      },
      {
        name: 'ResourcesCategories',
        path: 'categories',
        component: () => import('#/views/resources/categories.vue'),
        meta: {
          icon: 'lucide:folder-tree',
          title: '资源分类',
          hideInMenu: true,
        },
      },
    ],
  },
  {
    name: 'FileUploads',
    path: '/file-uploads',
    component: () => import('#/views/file-uploads/index.vue'),

    meta: {
      icon: 'lucide:paperclip',
      title: '文件管理',
    },
  },
  {
    name: 'SystemMiniApps',
    path: 'mini-apps',
    component: () => import('#/views/mini-apps/index.vue'),
    meta: {
      icon: 'lucide:smartphone',
      title: '小程序配置',
    },
  },
  {
    meta: {
      icon: 'carbon:user-role',
      order: 9999,
      title: $t('page.system.title'),
    },
    name: 'System',
    path: '/system',
    children: [
      {
        name: 'SystemAdmins',
        path: '/system/admins',
        component: () => import('#/views/system/admins/index.vue'),
        meta: {
          icon: 'lucide:user-cog',
          title: $t('page.system.admins'),
        },
      },
      {
        name: 'SystemRbac',
        path: '/system/rbac',
        component: () => import('#/views/system/roles-permissions/index.vue'),
        meta: {
          icon: 'lucide:shield-check',
          title: $t('page.system.rbac'),
        },
      },

      {
        name: 'LoginLogs',
        path: '/login-logs',
        component: () => import('#/views/login-logs/index.vue'),
        meta: {
          icon: 'lucide:log-in',
          title: $t('page.loginLogs.title'),
        },
      },
      // login-logs moved to top-level route
      // moved: scene and user-project routes relocated to root-level entries
      // resource routes moved to root level
    ],
  },
];

export default routes;
