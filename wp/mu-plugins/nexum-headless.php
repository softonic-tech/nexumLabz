<?php
/**
 * Plugin Name: Nexum Headless Support
 * Description: Contact form endpoint and CORS for the headless Next.js frontend.
 * Version: 2.0.0
 *
 * Upload this file to wp-content/mu-plugins/ on the WordPress install
 * (create the mu-plugins directory if it does not exist). mu-plugins need
 * no activation.
 *
 * v2 (supplement storefront): prices are PUBLIC, so the price-gating filter
 * and the customer-registration endpoint were removed. This plugin now only
 * provides the contact endpoint and CORS.
 */

defined('ABSPATH') || exit;

/**
 * Origins allowed to call the REST API from the browser.
 * Add/remove production domains before launch.
 */
const NEXUM_ALLOWED_ORIGINS = [
    'http://localhost:3000',
    'https://nexumlabs.com',
    'https://www.nexumlabs.com',
    'https://nexumlabs.eu',
    'https://www.nexumlabs.eu',
];

/**
 * CONTACT FORM — POST /wp-json/nexum/v1/contact {name, email, message}
 * Emails the site admin. The Next.js /api/contact route forwards to this.
 */
add_action('rest_api_init', function () {
    register_rest_route('nexum/v1', '/contact', [
        'methods'             => 'POST',
        'permission_callback' => '__return_true',
        'callback'            => function (WP_REST_Request $req) {
            $name    = sanitize_text_field((string) $req['name']);
            $email   = sanitize_email((string) $req['email']);
            $message = sanitize_textarea_field((string) $req['message']);

            if (!is_email($email) || $name === '' || $message === '') {
                return new WP_Error(
                    'invalid_input',
                    'Name, a valid email, and a message are required.',
                    ['status' => 400]
                );
            }

            $sent = wp_mail(
                get_option('admin_email'),
                'Nexum Labs contact form: ' . $name,
                $message . "\n\nReply to: " . $email,
                ['Reply-To: ' . $email]
            );

            if (!$sent) {
                return new WP_Error('send_failed', 'Could not send message.', ['status' => 502]);
            }

            return ['sent' => true];
        },
    ]);
});

/**
 * CORS — allow the Next.js origin to call the REST API with credentials
 * and read the CoCart cart-key header.
 */
add_action('rest_api_init', function () {
    remove_filter('rest_pre_serve_request', 'rest_send_cors_headers');
    add_filter('rest_pre_serve_request', function ($value) {
        $origin = get_http_origin();
        if ($origin && in_array($origin, NEXUM_ALLOWED_ORIGINS, true)) {
            header('Access-Control-Allow-Origin: ' . esc_url_raw($origin));
            header('Access-Control-Allow-Methods: GET, POST, DELETE, OPTIONS');
            header('Access-Control-Allow-Headers: Authorization, Content-Type, CoCart-API-Cart-Key');
            header('Access-Control-Expose-Headers: CoCart-API-Cart-Key');
            header('Access-Control-Allow-Credentials: true');
            header('Vary: Origin');
        }
        return $value;
    });
}, 15);
