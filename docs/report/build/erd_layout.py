# Layout hints for erd_dot.py (Graphviz dot), so the complete ERD fits a
# landscape page: the support and verification groups move down beside the
# requests, and the request's children sit on one row in a fixed order.
EDGE_ATTRS = {
    ('users', 'verificationRequests', 'submits (artisan)'): 'minlen=4',
    ('users', 'suggestions', 'proposes'): 'minlen=4',
    ('users', 'supportThreads', 'support chat'): 'minlen=4',
    ('users', 'adminLog', 'admin action on'): 'minlen=4',
}
EXTRA = [
    '{rank=same; offers; reviews; chatKey; messages; complaints; hiddenChats}',
    'offers -> reviews -> chatKey -> messages -> complaints -> hiddenChats [style=invis, dir=none]',
]
